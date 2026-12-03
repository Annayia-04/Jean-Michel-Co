// Garde de démarrage : le mode en ligne n'est prévu qu'en V3 (décision A3, risque R9).
//
// - La variable VERCEL (démo en ligne) est refusée partout : plus de construction ni d'exécution
//   au format Vercel.
// - Dans l'application de bureau (JM_BUREAU=1), DATABASE_URL est refusée : elle ferait partir la
//   base, les originaux et la table de correspondance dans une base distante. La coque Tauri vide
//   déjà l'environnement hérité de Windows ; ce contrôle est le second filet.
//
// En cas de refus, le serveur ne démarre pas et le message dit pourquoi. Aucun repli silencieux.

export class EnvironnementRefuse extends Error {}

export function verifierEnvironnement(env: NodeJS.ProcessEnv = process.env) {
  if (env["VERCEL"]) {
    throw new EnvironnementRefuse(
      "Démarrage refusé : le mode en ligne (VERCEL) est désactivé. Jean-Michel fonctionne uniquement sur le poste.",
    );
  }
  if (env["JM_BUREAU"] === "1" && env["DATABASE_URL"]) {
    throw new EnvironnementRefuse(
      "Démarrage refusé : DATABASE_URL est défini sur ce poste. L'application de bureau garde ses données en local ; retirez cette variable d'environnement.",
    );
  }
}
