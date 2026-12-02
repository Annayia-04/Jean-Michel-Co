// Lance le serveur de développement (`vite dev`) et le relance dans un processus neuf quand il le
// demande, au lieu de laisser Vite le redémarrer dans le même processus.
//
// Quand `vite.config.ts` ou un fichier `.env*` change (ou avec le raccourci « r »), Vite recrée
// son serveur sans quitter le processus. Le serveur TanStack Start ne se réinitialise pas dans ce
// cas : toutes les pages répondent ensuite « Cannot GET / ». Vérifié : sans ce lanceur, modifier
// `vite.config.ts` pendant `npm run dev` fait passer `GET /` de 200 à 404.
//
// Le plugin « redemarrage-complet » de `vite.config.ts` remplace ce redémarrage : il ferme le
// serveur et quitte avec le code CODE_REDEMARRAGE, que ce lanceur reconnaît.
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";

const CODE_REDEMARRAGE = 75;
const racine = resolve(import.meta.dirname, "..");
const vite = join(racine, "node_modules", "vite", "bin", "vite.js");

let enfant;

function lancer() {
  enfant = spawn(process.execPath, [vite, "dev", ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, LANCEUR_DEV_CODE_REDEMARRAGE: String(CODE_REDEMARRAGE) },
  });
  enfant.on("error", (erreur) => {
    console.error(`Impossible de lancer Vite (${vite}) :`, erreur.message);
    process.exit(1);
  });
  enfant.on("exit", (code, signal) => {
    if (code === CODE_REDEMARRAGE) {
      lancer();
      return;
    }
    process.exit(code ?? (signal ? 1 : 0));
  });
}

// Ctrl+C atteint déjà Vite par le terminal ; on transmet quand même le signal (cas d'un arrêt
// envoyé au seul lanceur), puis on sort avec le code de Vite.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => enfant?.kill(signal));
}

lancer();
