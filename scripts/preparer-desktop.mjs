// Prépare ce qu'il faut à `tauri build` : le binaire Node en sidecar, la page d'amorçage et les
// icônes. Le serveur compilé (`.output`) est embarqué par `bundle.resources`, pas recopié ici.
//
//   npm run build            → .output (serveur + client + fichiers d'exécution)
//   npm run desktop:prepare  → sidecar + page d'amorçage + icône
//   npm run desktop:build    → les deux, puis `tauri build`
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";

const racine = resolve(import.meta.dirname, "..");
const tauri = join(racine, "src-tauri");

function triple() {
  // Le triple exact vient de Rust quand il est installé ; sinon on déduit du système courant.
  try {
    const info = execFileSync("rustc", ["-vV"], { encoding: "utf8" });
    const ligne = info.split("\n").find((l) => l.startsWith("host:"));
    if (ligne) return ligne.replace("host:", "").trim();
  } catch {
    // Rust absent : on continue avec la déduction, le build échouera de toute façon plus loin.
  }
  if (process.platform === "win32")
    return process.arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
  if (process.platform === "darwin")
    return process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
  return process.arch === "arm64" ? "aarch64-unknown-linux-gnu" : "x86_64-unknown-linux-gnu";
}

const serveur = join(racine, ".output", "server", "index.mjs");
if (!existsSync(serveur)) {
  console.error("`.output` absent : lancez `npm run build` avant `desktop:prepare`.");
  process.exit(1);
}

// 1. Le sidecar : Node lui-même, renommé selon le triple attendu par Tauri.
//    Raison : la sortie nitro charge des modules natifs (`skia.node`) et PGlite par chemin, ce
//    qu'un binaire unique (`bun build --compile`, SEA) casserait.
const binaires = join(tauri, "binaries");
mkdirSync(binaires, { recursive: true });
const t = triple();
const cible = join(binaires, `node-${t}${process.platform === "win32" ? ".exe" : ""}`);
copyFileSync(process.execPath, cible);
console.log(`sidecar  : ${cible} (${(statSync(cible).size / 1024 / 1024).toFixed(1)} Mo)`);

// 2. La page d'amorçage : Tauri exige un `frontendDist`. La vraie interface est servie par le
//    serveur local ; cette page ne s'affiche qu'en cas d'échec du démarrage.
const dist = join(racine, "dist-ui");
mkdirSync(dist, { recursive: true });
writeFileSync(
  join(dist, "index.html"),
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Jean Michel</title></head>
<body style="font-family:system-ui;padding:3rem;color:#14161a;background:#f6f3ed">
<h1 style="font-weight:500">Le serveur local n'a pas démarré</h1>
<p>Fermez cette fenêtre et relancez l'application. Si le message revient, réinstallez-la :
le dossier <code>server</code> de l'application est incomplet.</p>
</body></html>`,
);

// 3. L'icône : Tauri refuse de construire sans elle. On emballe le PNG du projet dans un ICO.
const png = join(racine, "public", "logo-192.png");
const ico = join(tauri, "icons", "icon.ico");
if (existsSync(png) && !existsSync(ico)) {
  mkdirSync(dirname(ico), { recursive: true });
  const image = (await import("node:fs")).readFileSync(png);
  const entete = Buffer.alloc(22);
  entete.writeUInt16LE(0, 0); // réservé
  entete.writeUInt16LE(1, 2); // type : icône
  entete.writeUInt16LE(1, 4); // une image
  entete.writeUInt8(192, 6); // largeur
  entete.writeUInt8(192, 7); // hauteur
  entete.writeUInt8(0, 8); // palette
  entete.writeUInt8(0, 9); // réservé
  entete.writeUInt16LE(1, 10); // plans
  entete.writeUInt16LE(32, 12); // bits par pixel
  entete.writeUInt32LE(image.length, 14); // taille des données
  entete.writeUInt32LE(22, 18); // décalage des données
  writeFileSync(ico, Buffer.concat([entete, image]));
  console.log(`icône    : ${ico}`);
}

// Taille récursive : `statSync` sur un dossier ne donne que la taille de son entrée.
function peser(chemin) {
  try {
    const info = statSync(chemin);
    if (!info.isDirectory()) return info.size;
    return readdirSync(chemin).reduce((total, nom) => total + peser(join(chemin, nom)), 0);
  } catch {
    return 0;
  }
}
console.log(
  `prêt     : serveur ${(peser(join(racine, ".output")) / 1024 / 1024).toFixed(0)} Mo + Node ${(peser(cible) / 1024 / 1024).toFixed(0)} Mo`,
);
console.log("ensuite  : npx tauri build");
