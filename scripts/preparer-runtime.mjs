// Copie les fichiers d'exécution que le bundler ne peut pas embarquer dans `.output`.
//
// Deux modules lisent des fichiers à côté d'eux au lieu de les importer :
//   - PGlite ouvre `pglite.data`, `pglite.wasm` et `initdb.wasm` depuis le dossier du module ;
//   - tesseract.js charge `tesseract-core*.wasm` et le modèle français depuis des chemins calculés.
// Sans cette copie, le serveur de production démarre puis tombe en 500 à la première requête
// (ENOENT sur `pglite.data`). Vérifié : sans ce script, `GET /` renvoie 500.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const racine = resolve(import.meta.dirname, "..");
const libs = join(racine, ".output", "server", "_libs");
const require = createRequire(import.meta.url);

if (!existsSync(libs)) {
  console.error("`.output/server/_libs` absent : lancez `vite build` d'abord.");
  process.exit(1);
}

const copies = [];

// --- PGlite : base embarquée, fichiers voisins du module ---
// Les paquets n'exposent pas `package.json` : on résout l'entrée et on prend son dossier.
const pglite = dirname(require.resolve("@electric-sql/pglite"));
for (const fichier of ["pglite.data", "pglite.wasm", "initdb.wasm"]) {
  copies.push([join(pglite, fichier), join(libs, fichier)]);
}

// --- tesseract : moteur wasm + modèle français (aucun téléchargement à l'usage) ---
const runtime = join(libs, "tesseract");
mkdirSync(runtime, { recursive: true });

const noyau = dirname(require.resolve("tesseract.js-core"));
// Deux variantes suffisent : SIMD (tout x64 depuis 2008) et son repli. Les versions
// « relaxedsimd » et sans LSTM pèsent 8 Mo de plus pour rien.
const garder = /^(index\.js|tesseract-core(-simd)?-lstm\.(wasm\.)?(js|wasm))$/;
for (const fichier of readdirSync(noyau)) {
  if (garder.test(fichier)) copies.push([join(noyau, fichier), join(runtime, fichier)]);
}

// Le dossier du modèle est donné par le paquet lui-même : ne pas recopier « 4.0.0 » en dur.
const fra = require("@tesseract.js-data/fra");
for (const fichier of readdirSync(fra.langPath)) {
  if (fichier.startsWith("fra.")) copies.push([join(fra.langPath, fichier), join(runtime, fichier)]);
}

let octets = 0;
for (const [source, cible] of copies) {
  if (!existsSync(source)) {
    console.warn(`fichier absent, ignoré : ${source}`);
    continue;
  }
  copyFileSync(source, cible);
  octets += 1;
}
console.log(`runtime copié : ${octets} fichiers (PGlite, OCR) dans .output/server/_libs`);
