import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { GMAIL_ACTIF } from "@/lib/fonctions-coupees";
import { getRequest } from "@tanstack/react-start/server";
import { and, asc, count, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { createUserSchema, newUserSchema, setPasswordSchema, userRoles } from "@/lib/user-schema";
import {
  createCredentialUser,
  getSessionUser,
  lireSession,
  mustConfigureTwoFactor,
  resetTwoFactor,
  setUserPassword,
} from "@/server/auth";
import { estPosteDeTravail } from "@/server/session-poste";
import { COOKIE_MODE_SESSION } from "@/lib/poste";
import { getDb } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { logEvent } from "@/server/events";
import { ensureGmailScheduler } from "@/server/gmail";
import { getStoredSettings } from "@/server/settings";

async function sessionUser() {
  const current = await getSessionUser(getRequest().headers);
  if (!current) throw new Error("Session expirée : reconnectez-vous.");
  return current;
}

// Personne connectée, double authentification configurée quand elle est obligatoire.
async function authorizedUser() {
  const current = await sessionUser();
  if (await mustConfigureTwoFactor(current)) {
    throw new Error(
      "La double authentification est obligatoire : configurez-la depuis « Mon compte ».",
    );
  }
  return current;
}

// Pour les envois vers une IA : la personne autorisée ET l'identifiant de sa session, auquel
// l'approbation est liée. L'identifiant reste sur le serveur.
export async function personneEtSession() {
  const lu = await lireSession(getRequest().headers);
  if (!lu) throw new Error("Session expirée : reconnectez-vous.");
  if (await mustConfigureTwoFactor(lu.user)) {
    throw new Error(
      "La double authentification est obligatoire : configurez-la depuis « Mon compte ».",
    );
  }
  return { userId: lu.user.id, sessionId: lu.sessionId };
}

// Fonctions de « Mon compte » : permises même avant de configurer la double authentification.
export const requireSession = createMiddleware({ type: "function" }).server(async ({ next }) =>
  next({ context: { user: await sessionUser() } }),
);

// À placer sur chaque fonction serveur qui lit ou modifie des données : refuse les appels sans session.
export const requireUser = createMiddleware({ type: "function" }).server(async ({ next }) =>
  next({ context: { user: await authorizedUser() } }),
);

// Paramètres et gestion des comptes : réservés à l'administrateur.
export const requireAdmin = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const current = await authorizedUser();
  if (current.role !== "admin") throw new Error("Action réservée à l'administrateur.");
  return next({ context: { user: current } });
});

async function countUsers() {
  const db = await getDb();
  const [row] = await db.select({ n: count() }).from(user);
  return row?.n ?? 0;
}

// Contexte de toutes les pages : personne connectée, nom de l'organisation, politique 2FA.
export const getAppContext = createServerFn({ method: "GET" }).handler(async () => {
  if (GMAIL_ACTIF) ensureGmailScheduler();
  const [current, s] = await Promise.all([
    getSessionUser(getRequest().headers),
    getStoredSettings(),
  ]);
  return {
    user: current,
    orgName: s.organisation.name,
    // Sur un poste, la double authentification n'a pas d'objet : il n'y a qu'une session.
    require2fa: estPosteDeTravail() ? false : s.securite.require2fa,
    retentionMonths: s.securite.retentionMonths,
    // Les deux IA (documents et assistant) tournent sur ce poste : seul cas où l'interface peut
    // promettre que rien ne quitte l'ordinateur (lot L5 de l'audit, E6 ; point P1 ouvert).
    iaLocale: s.ia.provider === "ollama" && s.ia.assistantProvider === "ollama",
  };
});

export const getSetupState = createServerFn({ method: "GET" }).handler(async () => ({
  hasUsers: (await countUsers()) > 0,
  // Bureau : l'écran de connexion doit pouvoir proposer de revenir à la session du poste.
  poste: estPosteDeTravail(),
}));

/**
 * Bascule le poste entre la session de la machine et une vraie connexion par mot de passe.
 *
 * « compte » est le mode démonstration : on se déconnecte pour de bon et on entre sous une autre
 * identité. « poste » rend la main au compte Windows — c'est aussi la porte de sortie si l'on ne
 * connaît plus aucun mot de passe sur le poste.
 */
export const definirModeSession = createServerFn({ method: "POST" })
  .validator(z.object({ mode: z.enum(["poste", "compte"]) }))
  .handler(async ({ data }) => {
    const { deleteCookie, setCookie } = await import("@tanstack/react-start/server");
    if (data.mode === "compte") {
      setCookie(COOKIE_MODE_SESSION, "compte", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 12, // une démonstration ne dure pas une journée
      });
    } else {
      deleteCookie(COOKIE_MODE_SESSION, { path: "/" });
    }
    return { mode: data.mode };
  });

// Premier démarrage uniquement : tant qu'aucun compte n'existe, la page de connexion propose
// d'en créer un. Ce premier compte est administrateur.
export const createFirstUser = createServerFn({ method: "POST" })
  .validator(newUserSchema)
  .handler(async ({ data }) => {
    if ((await countUsers()) > 0) throw new Error("Un premier compte existe déjà.");
    const created = await createCredentialUser({ ...data, role: "admin" });
    await logEvent(await getDb(), {
      type: "utilisateur_cree",
      actorId: created.id,
      details: { name: data.name, role: "admin" },
    });
  });

async function userName(id: string) {
  const db = await getDb();
  const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, id));
  return row?.name ?? null;
}

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async () => {
    const db = await getDb();
    const rows = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        twoFactorEnabled: user.twoFactorEnabled,
        backupEmail: user.backupEmail,
        createdAt: user.createdAt,
      })
      .from(user)
      .orderBy(asc(user.name));
    // L'adresse de secours reste privée : l'administrateur voit seulement si elle existe.
    return rows.map(({ backupEmail, ...u }) => ({ ...u, hasBackupEmail: !!backupEmail }));
  });

export const createUser = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(createUserSchema)
  .handler(async ({ data, context }) => {
    await createCredentialUser(data);
    await logEvent(await getDb(), {
      type: "utilisateur_cree",
      actorId: context.user.id,
      details: { name: data.name, role: data.role },
    });
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(z.object({ id: z.string().min(1), role: z.enum(userRoles) }))
  .handler(async ({ data, context }) => {
    const db = await getDb();
    if (data.id === context.user.id && data.role !== "admin") {
      // Évite de se retirer soi-même le dernier accès administrateur.
      const [row] = await db
        .select({ n: count() })
        .from(user)
        .where(and(eq(user.role, "admin"), ne(user.id, context.user.id)));
      if ((row?.n ?? 0) === 0) {
        throw new Error("Il doit rester au moins un administrateur.");
      }
    }
    await db.update(user).set({ role: data.role }).where(eq(user.id, data.id));
    await logEvent(db, {
      type: "role_modifie",
      actorId: context.user.id,
      details: { name: await userName(data.id), role: data.role },
    });
  });

export const resetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(setPasswordSchema)
  .handler(async ({ data, context }) => {
    await setUserPassword(data.id, data.password);
    await logEvent(await getDb(), {
      type: "mot_de_passe_reinitialise",
      actorId: context.user.id,
      details: { name: await userName(data.id) },
    });
  });

// Téléphone perdu sans adresse de secours : la personne configurera de nouveau la double
// authentification à sa prochaine connexion.
export const resetUserTwoFactor = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    if (data.id === context.user.id) {
      throw new Error("Pour votre propre compte, passez par « Mon compte ».");
    }
    await resetTwoFactor(data.id);
    await logEvent(await getDb(), {
      type: "double_auth_reinitialisee",
      actorId: context.user.id,
      details: { name: await userName(data.id) },
    });
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    if (data.id === context.user.id)
      throw new Error("Vous ne pouvez pas supprimer votre propre compte.");
    const db = await getDb();
    const name = await userName(data.id);
    await db.delete(user).where(eq(user.id, data.id));
    await logEvent(db, {
      type: "utilisateur_supprime",
      actorId: context.user.id,
      details: { name },
    });
  });
