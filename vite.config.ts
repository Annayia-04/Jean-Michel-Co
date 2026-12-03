// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv, type Plugin } from "vite";

// Windows : lancé depuis un dossier dont la lettre de lecteur est en minuscule (« c:\… », cas du
// terminal de VS Code), Vite et Node résolvent les mêmes modules sous deux chemins (« c:\ » et
// « C:\ ») : React est chargé deux fois et le rendu serveur échoue (« Invalid hook call », erreur
// 500 sur /connexion). On met la lettre en majuscule avant que Vite ne calcule la racine du projet.
const dossierCourant = process.cwd();
if (process.platform === "win32" && /^[a-z]:/.test(dossierCourant)) {
  process.chdir(dossierCourant[0]!.toUpperCase() + dossierCourant.slice(1));
}

// Rend les variables de .env / .env.local (DATABASE_URL, OPENAI_API_KEY…) accessibles au code serveur
// via process.env pendant le développement. Seules les variables VITE_* sont exposées au navigateur.
for (const [key, value] of Object.entries(
  loadEnv(process.env["NODE_ENV"] ?? "development", process.cwd(), ""),
)) {
  // Un fichier écrit par Windows PowerShell 5.1 (Out-File -Encoding utf8) commence par un caractère
  // invisible (BOM), collé au nom de la première variable : on le retire.
  process.env[key.replace(/^﻿/, "")] ??= value;
}

// Quand vite.config.ts ou un fichier .env change, Vite recrée son serveur dans le même processus,
// mais TanStack Start ne s'y réinitialise pas : toutes les pages répondent ensuite « Cannot GET / ».
// Lancé par scripts/lancer-dev.mjs (npm run dev), le serveur se ferme à la place avec le code convenu
// et le lanceur démarre un processus neuf. Lancé directement (`vite dev`), rien ne change.
const codeRedemarrage = Number(process.env["LANCEUR_DEV_CODE_REDEMARRAGE"]);
const redemarrageComplet: Plugin = {
  name: "jean-michel:redemarrage-complet",
  apply: "serve",
  configureServer(server) {
    if (!Number.isInteger(codeRedemarrage) || codeRedemarrage <= 0) return;
    server.restart = async () => {
      server.config.logger.info("Redémarrage complet du serveur…", { timestamp: true });
      // Libère le port avant de quitter ; au-delà de 5 s, on quitte quand même.
      await Promise.race([server.close(), new Promise((fin) => setTimeout(fin, 5000))]);
      process.exit(codeRedemarrage);
    };
  },
};

export default defineConfig({
  plugins: [redemarrageComplet],
  // Sécurité : le serveur n'écoute que sur cette machine (127.0.0.1), jamais sur le réseau local.
  // Par défaut, la configuration Lovable écoute sur toutes les interfaces (« :: »).
  vite: {
    server: { host: "127.0.0.1" },
    preview: { host: "127.0.0.1" },
    // Modules de l'OCR, utilisés seulement côté serveur : Vite les trouvait en parcourant le code
    // et échouait à les préparer pour le navigateur (module natif), ce qui bloquait le chargement
    // de toutes les pages en développement.
    optimizeDeps: { exclude: ["@napi-rs/canvas", "tesseract.js", "@tesseract.js-data/fra"] },
  },
  // L'outil s'installe et tourne sur le PC de l'utilisatrice (base embarquée, OCR natif) :
  // serveur Node local plutôt que la cible Cloudflare par défaut de Lovable. Sur Vercel (variable
  // VERCEL fournie pendant la construction) : format Vercel, pour la démo en ligne.
  nitro: {
    preset: process.env["VERCEL"] ? "vercel" : "node-server",
    // L'OCR lit des fichiers à côté de son code (script du « worker », modèle français) : ces
    // paquets sont copiés tels quels au lieu d'être fondus dans le code serveur.
    // Option transmise telle quelle à Nitro par la configuration Lovable, mais absente de son type.
    // @ts-expect-error traceDeps est bien pris en compte à la construction.
    traceDeps: ["tesseract.js*", "tesseract.js-core*", "@tesseract.js-data/fra*"],
    routeRules: {
      // Les fichiers d'actifs portent une empreinte dans leur nom : ils peuvent rester un an.
      "/assets/**": { headers: { "cache-control": "public, max-age=31536000, immutable" } },
      // Les pages, non. Sans cet en-tête, WebView2 gardait le HTML d'avant une mise à jour et
      // l'écran continuait de montrer l'ancienne version — les liens ajoutés restaient absents.
      "/**": { headers: { "cache-control": "no-store" } },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
