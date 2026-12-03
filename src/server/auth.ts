import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { twoFactor as twoFactorPlugin } from "better-auth/plugins/two-factor";
import { and, eq, like } from "drizzle-orm";
import { LOGIN_CODE_MINUTES, type UserRole } from "../lib/user-schema";
import { getDb } from "./db/client";
import { account, session, twoFactor, user, verification } from "./db/schema";
import { sendMail } from "./mail";
import { getStoredSettings } from "./settings";
import { estPosteDeTravail, utilisateurDuPoste } from "./session-poste";
import { COOKIE_MODE_SESSION, type ModeSession } from "@/lib/poste";

const NO_BACKUP_EMAIL =
  "Aucune adresse e-mail de secours n'est enregistrée pour ce compte. Demandez à l'administrateur de réinitialiser votre double authentification.";

// Le code envoyé par e-mail sert uniquement à se connecter sans téléphone : il ne permet pas
// d'activer la double authentification sans application d'authentification.
const EMAIL_CODE_PATHS = new Set(["/two-factor/send-otp", "/two-factor/verify-otp"]);

function loginCodeMessage(to: string, code: string) {
  return {
    to,
    subject: "Hackathon Oreegami : votre code de connexion",
    text: [
      "Bonjour,",
      "",
      `Voici votre code de connexion à Hackathon Oreegami : ${code}`,
      "",
      `Il est valable ${LOGIN_CODE_MINUTES} minutes.`,
      "Si vous n'avez pas demandé ce code, quelqu'un connaît peut-être votre mot de passe : changez-le depuis « Mon compte » et prévenez votre administrateur.",
    ].join("\n"),
  };
}

// « localhost » et « 127.0.0.1 » désignent la même machine : la connexion doit marcher avec les deux
// adresses (sinon refus « origine invalide », affiché comme un mauvais mot de passe).
function localOrigins() {
  try {
    const url = new URL(process.env["BETTER_AUTH_URL"] ?? "http://localhost:8080");
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return [];
    return ["localhost", "127.0.0.1"].map(
      (h) => `${url.protocol}//${h}${url.port ? `:${url.port}` : ""}`,
    );
  } catch {
    return [];
  }
}

async function createAuth() {
  const db = await getDb();
  const url = process.env["BETTER_AUTH_URL"];
  return betterAuth({
    ...(url ? { baseURL: url } : {}),
    trustedOrigins: localOrigins(),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification, twoFactor },
    }),
    // Pas d'inscription libre : les comptes sont créés depuis la page « Utilisateurs ».
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10 },
    session: { expiresIn: 60 * 60 * 24 * 7 }, // 7 jours
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "recruteur", input: false },
        // Modifiée uniquement depuis « Mon compte », après confirmation par code.
        backupEmail: { type: "string", required: false, input: false },
      },
    },
    // Plus de codes de secours : l'adresse e-mail de secours les remplace.
    disabledPaths: ["/two-factor/verify-backup-code", "/two-factor/generate-backup-codes"],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const body = ctx.body as { method?: string } | undefined;
        const emailOnly =
          (ctx.path === "/two-factor/enable" && body?.method === "otp") ||
          (EMAIL_CODE_PATHS.has(ctx.path) &&
            (await getSessionFromCtx(ctx, { disableRefresh: true })) !== null);
        if (emailOnly) {
          throw APIError.from("FORBIDDEN", {
            code: "EMAIL_CODE_LOGIN_ONLY",
            message: "Le code envoyé par e-mail sert uniquement à la connexion.",
          });
        }
      }),
    },
    // Double authentification : code à 6 chiffres d'une application sur le téléphone ; en
    // secours, code à usage unique envoyé à l'adresse e-mail de secours.
    plugins: [
      twoFactorPlugin({
        issuer: "Hackathon Oreegami",
        backupCodeOptions: { amount: 0 },
        otpOptions: {
          period: LOGIN_CODE_MINUTES,
          storeOTP: "hashed",
          // Vérification synchrone : le message « aucune adresse » s'affiche à la connexion.
          sendOTP: ({ user: u, otp }) => {
            const to = (u as { backupEmail?: string | null }).backupEmail;
            if (!to) {
              throw APIError.from("BAD_REQUEST", {
                code: "NO_BACKUP_EMAIL",
                message: NO_BACKUP_EMAIL,
              });
            }
            return sendMail(loginCodeMessage(to, otp));
          },
        },
      }),
    ],
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
      // Dans la coque de bureau, toutes les requêtes viennent de la boucle locale : aucune adresse
      // client ne peut être déduite, et Better Auth retomberait sur un seau partagé unique pour
      // `/connexion` — trois essais ratés y bloqueraient l'unique utilisatrice. Sur une appli
      // mono-utilisateur non exposée au réseau, on renonce à ce compteur plutôt que de le fausser.
      ...(process.env["JM_BUREAU"] === "1" ? { ipAddress: { disableIpTracking: true } } : {}),
    },
  });
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;

const globalForAuth = globalThis as unknown as { __oreegamiAuth?: Promise<Auth> | undefined };

export function getAuth(): Promise<Auth> {
  globalForAuth.__oreegamiAuth ??= createAuth().catch((error) => {
    globalForAuth.__oreegamiAuth = undefined;
    throw error;
  });
  return globalForAuth.__oreegamiAuth;
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  twoFactorEnabled: boolean;
  backupEmail: string | null;
};

/** Le mode de session demandé par le navigateur (« compte » = vraie connexion par mot de passe). */
export function modeSession(headers: Headers): ModeSession {
  const biscuit = lireBiscuit(headers, COOKIE_MODE_SESSION);
  return biscuit === "compte" ? "compte" : "poste";
}

function lireBiscuit(headers: Headers, nom: string): string | null {
  const brut = headers.get("cookie");
  if (!brut) return null;
  for (const morceau of brut.split(";")) {
    const [cle, ...reste] = morceau.trim().split("=");
    if (cle === nom) return decodeURIComponent(reste.join("="));
  }
  return null;
}

// Session d'un poste (application de bureau) : une par lancement du serveur. Les approbations
// d'envoi y sont rattachées ; elles ne survivent donc pas à un redémarrage (elles sont en mémoire).
const SESSION_DU_POSTE = `poste:${crypto.randomUUID()}`;

// Personne connectée et identifiant de sa session. L'identifiant ne part jamais au navigateur :
// il sert à lier une approbation d'envoi à la session qui l'a donnée (directive § 5.2).
export async function lireSession(
  headers: Headers,
): Promise<{ user: SessionUser; sessionId: string } | null> {
  if (estPosteDeTravail() && modeSession(headers) !== "compte") {
    const user = await getSessionUser(headers);
    return user ? { user, sessionId: SESSION_DU_POSTE } : null;
  }
  const auth = await getAuth();
  const result = await auth.api.getSession({ headers });
  const user = result ? await getSessionUser(headers) : null;
  return result && user ? { user, sessionId: `compte:${result.session.id}` } : null;
}

export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  // Bureau : une seule session, celle du poste. Aucun mot de passe à demander à des collègues
  // pour lire des documents qui sont déjà dans leur dossier utilisateur.
  //
  // Exception : le mode « compte », demandé pour une démonstration — on se déconnecte vraiment
  // et on entre sous une autre identité. Il exige alors une session Better Auth, comme en ligne.
  if (estPosteDeTravail() && modeSession(headers) !== "compte") {
    const poste = await utilisateurDuPoste();
    return {
      id: poste.id,
      name: poste.name,
      email: poste.email,
      role: "admin",
      twoFactorEnabled: true,
      backupEmail: null,
    };
  }
  const auth = await getAuth();
  const result = await auth.api.getSession({ headers });
  if (!result) return null;
  const u = result.user as typeof result.user & {
    role?: string;
    twoFactorEnabled?: boolean | null;
    backupEmail?: string | null;
  };
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role === "admin" ? "admin" : "recruteur",
    twoFactorEnabled: !!u.twoFactorEnabled,
    backupEmail: u.backupEmail ?? null,
  };
}

// Double authentification obligatoire et pas encore configurée : seul « Mon compte » est permis.
export async function mustConfigureTwoFactor(current: SessionUser) {
  return !current.twoFactorEnabled && (await getStoredSettings()).securite.require2fa;
}

// Personne connectée et autorisée à consulter les données (téléchargements, exports).
export async function getAuthorizedUser(headers: Headers) {
  const current = await getSessionUser(headers);
  return current && !(await mustConfigureTwoFactor(current)) ? current : null;
}

// Vérifie le mot de passe actuel (changement de l'adresse e-mail de secours).
export async function checkPassword(userId: string, password: string) {
  const ctx = await (await getAuth()).$context;
  const credential = await ctx.internalAdapter.findCredentialAccount(userId);
  if (!credential?.password) return false;
  return ctx.password.verify({ hash: credential.password, password });
}

// Téléphone perdu sans adresse de secours : l'administrateur efface la double authentification.
// La personne est déconnectée partout et la configure de nouveau à sa prochaine connexion.
export async function resetTwoFactor(userId: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.delete(twoFactor).where(eq(twoFactor.userId, userId));
    await tx.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, userId));
    // Ordinateurs « de confiance » (sans code pendant 30 jours) et sessions ouvertes.
    await tx
      .delete(verification)
      .where(and(eq(verification.value, userId), like(verification.identifier, "trust-device-%")));
    await tx.delete(session).where(eq(session.userId, userId));
  });
}

// Crée un compte e-mail + mot de passe sans passer par l'inscription publique (désactivée).
export async function createCredentialUser(input: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}) {
  const auth = await getAuth();
  const ctx = await auth.$context;
  const email = input.email.toLowerCase();
  if (await ctx.internalAdapter.findUserByEmail(email)) {
    throw new Error("Un compte existe déjà avec cette adresse e-mail.");
  }
  const hash = await ctx.password.hash(input.password);
  const created = await ctx.internalAdapter.createUser(
    { name: input.name, email, emailVerified: true, role: input.role },
    { method: "admin" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: created.id,
    providerId: "credential",
    accountId: created.id,
    password: hash,
  });
  return created;
}

// Définit un nouveau mot de passe (oubli, départ…) et déconnecte l'utilisateur partout.
export async function setUserPassword(userId: string, password: string) {
  const auth = await getAuth();
  const ctx = await auth.$context;
  await ctx.internalAdapter.updatePassword(userId, await ctx.password.hash(password));
  await ctx.internalAdapter.deleteUserSessions(userId);
}

// Pour les envois vers une IA : la personne autorisée ET l'identifiant de sa session, auquel
// l'approbation est liée (directive § 5.2). À appeler dans le gestionnaire d'une fonction serveur
// (après le middleware requireUser) ; l'identifiant reste sur le serveur.
export async function personneEtSession() {
  const { getRequest } = await import("@tanstack/react-start/server");
  const lu = await lireSession(getRequest().headers);
  if (!lu) throw new Error("Session expirée : reconnectez-vous.");
  if (await mustConfigureTwoFactor(lu.user)) {
    throw new Error(
      "La double authentification est obligatoire : configurez-la depuis « Mon compte ».",
    );
  }
  return { userId: lu.user.id, sessionId: lu.sessionId };
}
