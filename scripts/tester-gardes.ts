// Teste les gardes du serveur, sans le lancer : jeton du poste (src/server/garde-poste.ts),
// environnement refusé et profil de démonstration (src/server/garde-environnement.ts).
// Directive du 3 décembre : § 5.6 (la bascule compte / poste ne contourne pas le jeton du poste) et
// § 5.7 (réinitialisation de démo seulement sur un profil fictif). Jeton tiré au hasard ici.
// Usage : npm run test:gardes

import { randomUUID } from "node:crypto";
import { ENTREE_POSTE, verifierRequetePoste } from "../src/server/garde-poste";
import { verifierEnvironnement, verifierProfilFictif } from "../src/server/garde-environnement";
import { COOKIE_MODE_SESSION } from "../src/lib/poste";

let echecs = 0;
let verifications = 0;
function verifier(nom: string, ok: boolean, detail = "") {
  verifications++;
  if (!ok) echecs++;
  console.log(`${ok ? "OK  " : "ÉCHEC"} ${nom}${detail ? ` (${detail})` : ""}`);
}
const leve = (fn: () => void) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};

const jeton = `${randomUUID()}${randomUUID()}`.replaceAll("-", "");
const env = { JM_BUREAU: "1", JM_JETON_POSTE: jeton, PORT: "43210" } as NodeJS.ProcessEnv;
const requete = (chemin: string, entetes: Record<string, string> = {}) =>
  new Request(`http://127.0.0.1:43210${chemin}`, {
    headers: { host: "127.0.0.1:43210", ...entetes },
  });
const statut = (r: Response | null) => (r ? r.status : 200);

console.log("--- Jeton du poste (§ 5.6) ---");
verifier(
  "hors application de bureau : pas de garde",
  verifierRequetePoste(requete("/"), {}) === null,
);
verifier(
  "sans cookie du poste : refus 401",
  statut(verifierRequetePoste(requete("/"), env)) === 401,
);
verifier(
  "mode « compte » demandé sans cookie du poste : refus 401",
  statut(verifierRequetePoste(requete("/", { cookie: `${COOKIE_MODE_SESSION}=compte` }), env)) ===
    401,
);
verifier(
  "fonction serveur sans cookie du poste : refus 401",
  statut(
    verifierRequetePoste(
      requete("/_serverFn/definirModeSession", { cookie: `${COOKIE_MODE_SESSION}=poste` }),
      env,
    ),
  ) === 401,
);
verifier(
  "mauvais jeton dans le cookie : refus 401",
  statut(
    verifierRequetePoste(requete("/", { cookie: `jm_poste=${"x".repeat(jeton.length)}` }), env),
  ) === 401,
);
verifier(
  "bon cookie du poste : accepté",
  verifierRequetePoste(
    requete("/", { cookie: `jm_poste=${jeton}; ${COOKIE_MODE_SESSION}=compte` }),
    env,
  ) === null,
);
const autreHote = new Request("http://127.0.0.1:43210/", {
  headers: { host: "exemple.test:43210", cookie: `jm_poste=${jeton}` },
});
verifier(
  "autre nom d'hôte (rebinding) : refus 403",
  statut(verifierRequetePoste(autreHote, env)) === 403,
);
verifier(
  "entrée avec mauvais jeton : refus 401",
  statut(verifierRequetePoste(requete(`${ENTREE_POSTE}?jeton=faux`), env)) === 401,
);
const entree = verifierRequetePoste(requete(`${ENTREE_POSTE}?jeton=${jeton}`), env);
verifier(
  "entrée avec bon jeton : cookie HttpOnly SameSite=Strict",
  statut(entree) === 303 &&
    /HttpOnly; SameSite=Strict/.test(entree?.headers.get("set-cookie") ?? ""),
);
verifier(
  "jeton trop court : refus 503",
  statut(verifierRequetePoste(requete("/"), { ...env, JM_JETON_POSTE: "court" })) === 503,
);

console.log("\n--- Environnement et profil de démonstration (§ 5.7) ---");
verifier(
  "VERCEL refusé",
  leve(() => verifierEnvironnement({ VERCEL: "1" } as NodeJS.ProcessEnv)),
);
verifier(
  "DATABASE_URL refusé sur le poste",
  leve(() =>
    verifierEnvironnement({
      JM_BUREAU: "1",
      DATABASE_URL: "postgres://exemple.test/x",
    } as NodeJS.ProcessEnv),
  ),
);
verifier(
  "environnement de développement accepté",
  !leve(() => verifierEnvironnement({} as NodeJS.ProcessEnv)),
);
verifier(
  "réinitialisation : refusée par défaut",
  leve(() => verifierProfilFictif({} as NodeJS.ProcessEnv)),
);
verifier(
  "réinitialisation : refusée sur le poste même avec le profil fictif",
  leve(() =>
    verifierProfilFictif({
      JM_BUREAU: "1",
      JM_PROFIL_FICTIF: "1",
      OREEGAMI_DATA_DIR: "D:/demo",
    } as NodeJS.ProcessEnv),
  ),
);
verifier(
  "réinitialisation : refusée sans dossier de données dédié",
  leve(() => verifierProfilFictif({ JM_PROFIL_FICTIF: "1" } as NodeJS.ProcessEnv)),
);
verifier(
  "réinitialisation : acceptée sur un profil fictif déclaré",
  !leve(() =>
    verifierProfilFictif({
      JM_PROFIL_FICTIF: "1",
      OREEGAMI_DATA_DIR: "D:/demo",
    } as NodeJS.ProcessEnv),
  ),
);

console.log(
  `\n${verifications} vérifications exécutées, 0 ignorée. ${echecs ? `${echecs} échec(s).` : "Tout est conforme."}`,
);
process.exit(echecs ? 1 : 0);
