// Copie les fichiers d'exécution que le bundler ne peut pas embarquer dans `.output`.
//
// Deux modules lisent des fichiers à côté d'eux au lieu de les importer :
//   - PGlite ouvre `pglite.data`, `pglite.wasm` et `initdb.wasm` depuis le dossier du module ;
//   - tesseract.js charge `tesseract-core*.wasm` et le modèle français depuis des chemins calculés.
// Sans cette copie, le serveur de production démarre puis tombe en 500 à la première requête
// (ENOENT sur `pglite.data`). Vérifié : sans ce script, `GET /` renvoie 500.
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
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
  if (fichier.startsWith("fra."))
    copies.push([join(fra.langPath, fichier), join(runtime, fichier)]);
}

// --- dictée locale : onnxruntime (moteur de Whisper) ---
// Le greffon natif est résolu par son propre paquet, pas par le bundle : sans cette copie,
// `import("onnxruntime-node")` échoue dans `.output` et la dictée meurt à la première phrase.
// Seule la cible Windows x64 est embarquée : l'installateur ne sert que ce poste, et les trois
// autres plateformes pèsent 220 Mo de plus pour rien.
// `require.resolve` rend `dist/index.js` : on remonte à la racine du paquet.
const onnx = racinePaquet("onnxruntime-node");
// Le paquet entier est recopié sous `node_modules` : c'est là que Node le cherche depuis
// `.output/server`, et transformers l'importe lui-même — on ne peut pas lui donner de chemin.
const onnxCible = join(racine, ".output", "server", "node_modules", "onnxruntime-node");
copyFileSync(
  join(onnx, "package.json"),
  (() => {
    mkdirSync(onnxCible, { recursive: true });
    return join(onnxCible, "package.json");
  })(),
);
cpSync(join(onnx, "dist"), join(onnxCible, "dist"), { recursive: true });

// `onnxruntime-node` s'appuie sur `onnxruntime-common` : le bundler embarque le premier mais pas
// le second, et l'application installée s'arrête sur « Cannot find module 'onnxruntime-common' ».
// `require.resolve` rend un fichier profond (`dist/cjs/index.js`) : on remonte jusqu'au dossier
// qui porte le `package.json`, sinon on recopie un sous-dossier et le paquet reste introuvable.
function racinePaquet(nom) {
  let dossier = dirname(require.resolve(nom));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dossier, "package.json"))) return dossier;
    dossier = resolve(dossier, "..");
  }
  throw new Error(`racine introuvable pour ${nom}`);
}

const commun = racinePaquet("onnxruntime-common");
const communCible = join(racine, ".output", "server", "node_modules", "onnxruntime-common");
cpSync(commun, communCible, { recursive: true });
const greffon = join(onnx, "bin", "napi-v6", "win32", "x64");
if (existsSync(greffon)) {
  cpSync(greffon, join(onnxCible, "bin", "napi-v6", "win32", "x64"), { recursive: true });
} else {
  console.warn(`greffon onnxruntime absent : ${greffon}`);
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
console.log(`runtime copié : ${octets} fichiers (PGlite, OCR, dictée) dans .output/server/_libs`);
