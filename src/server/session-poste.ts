import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { userInfo } from "node:os";
import { getDb } from "./db/client";
import { user as utilisateurs } from "./db/schema";

// Session du poste (application de bureau).
//
// Sur un poste, l'application n'a qu'un usage : celui de la personne devant l'écran. Demander un
// compte et un mot de passe à chaque collègue n'ajoute aucune sécurité — la base est déjà dans son
// dossier, en clair, et le serveur n'écoute que sur la boucle locale — mais empêchait bel et bien
// les gens d'entrer. Une seule session, celle de la machine, créée au premier lancement.
//
// Ce que cela veut dire, et qu'il faut savoir : quiconque ouvre la session Windows ouvre
// l'application, avec les droits d'administration. C'est le choix du poste de travail, pas celui
// d'un serveur partagé — en mode hébergé (DATABASE_URL), Better Auth reprend la main.

const COURRIEL_DU_POSTE = "poste@jean-michel.local";
// Le prénom affiché vient du compte Windows : « Bonjour Angel. » plutôt que « Bonjour Poste. ».
// À défaut, on s'abstient de nommer (voir `nomDuPoste`).
function nomDuPoste() {
  const brut = userInfo().username ?? "";
  const nom = brut.split("\\").pop()?.trim() ?? "";
  if (!nom) return PLACEHOLDER;
  return nom.charAt(0).toUpperCase() + nom.slice(1);
}
const PLACEHOLDER = "Poste local";

export function estPosteDeTravail() {
  return process.env["JM_BUREAU"] === "1";
}

type LigneUtilisateur = typeof utilisateurs.$inferSelect;
let cache: LigneUtilisateur | null = null;

/** Le compte unique du poste, créé une fois puis relu. */
export async function utilisateurDuPoste(): Promise<LigneUtilisateur> {
  if (cache) return cache;
  const db = await getDb();
  const [existant] = await db
    .select()
    .from(utilisateurs)
    .where(eq(utilisateurs.email, COURRIEL_DU_POSTE))
    .limit(1);
  if (existant) {
    // Comptes créés avant ce réglage : le nom générique est remplacé une fois par celui du poste.
    if (existant.name === PLACEHOLDER) {
      const nom = nomDuPoste();
      if (nom !== PLACEHOLDER) {
        await db
          .update(utilisateurs)
          .set({ name: nom, updatedAt: new Date() })
          .where(eq(utilisateurs.id, existant.id));
        existant.name = nom;
      }
    }
    cache = existant;
    return existant;
  }

  const maintenant = new Date();
  const ligne: LigneUtilisateur = {
    id: randomUUID(),
    name: nomDuPoste(),
    email: COURRIEL_DU_POSTE,
    emailVerified: true,
    image: null,
    role: "admin",
    // La double authentification n'a pas de sens sur une session de poste : elle est considérée
    // comme déjà réglée, sinon la garde du routeur renverrait indéfiniment vers « Mon compte ».
    twoFactorEnabled: true,
    backupEmail: null,
    createdAt: maintenant,
    updatedAt: maintenant,
  };
  await db.insert(utilisateurs).values(ligne);
  cache = ligne;
  return ligne;
}
