// Mesure l'anonymisation actuelle (règles du module RH) sur le corpus fictif, sans base ni IA :
// même chaîne que l'import d'un CV (readCv puis anonymize), comparée à verite-terrain.json.
// Usage : npm run test:anonymisation  (option --details pour afficher le texte masqué)

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { anonymize, findLeaks } from "../src/lib/anonymize";
import { readDocument as readCv } from "../src/server/ocr";

type Sensible = { valeur: string; categorie: string; politique: string };
type Doc = {
  fichier: string;
  type: string;
  format: string;
  sensibles: Sensible[];
  aGarder: string[];
};

const ROOT = join(import.meta.dirname, "..", "corpus-fictif");
const details = process.argv.includes("--details");
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
// Catégories qui ne sont pas du texte (images, propriétés du fichier) : vérifiées ailleurs.
const HORS_TEXTE = new Set(["metadonnee", "signature", "logo"]);

const verite = JSON.parse(await readFile(join(ROOT, "verite-terrain.json"), "utf8")) as {
  documents: Doc[];
};
const filtre = process.argv.find((a) => a.startsWith("--type="))?.slice(7);
let totalAttendu = 0;
let totalMasque = 0;

for (const doc of verite.documents.filter((d) => !filtre || d.type === filtre)) {
  const fileName = doc.fichier.split("/").pop()!;
  const cv = await readCv(new Uint8Array(await readFile(join(ROOT, doc.fichier))));
  console.log(`\n=== ${doc.fichier} (${doc.format})`);
  if (!cv.readable) {
    console.log("  ILLISIBLE : aucun texte extrait (scan), rien n'est masqué. OCR nécessaire.");
    continue;
  }
  const anon = anonymize(cv.text, fileName, cv.author);
  const original = norm(cv.text);
  const masque = norm(anon.masked);

  const fuites: string[] = [];
  const absents: string[] = [];
  let attendu = 0;
  let ok = 0;
  for (const s of doc.sensibles) {
    if (s.politique !== "masquer" || HORS_TEXTE.has(s.categorie)) continue;
    const v = norm(s.valeur);
    if (!original.includes(v)) {
      absents.push(s.valeur);
      continue;
    }
    attendu++;
    if (masque.includes(v)) fuites.push(`${s.valeur} [${s.categorie}]`);
    else ok++;
  }
  totalAttendu += attendu;
  totalMasque += ok;
  const garde = doc.aGarder.filter((g) => !masque.includes(norm(g)));
  const aDecider = doc.sensibles
    .filter((s) => s.politique === "a_decider" && original.includes(norm(s.valeur)))
    .map((s) => `${s.valeur} : ${masque.includes(norm(s.valeur)) ? "en clair" : "masqué"}`);

  console.log(
    `  Masqués : ${ok}/${attendu}  |  éléments masqués par l'outil : ${anon.items.length}`,
  );
  if (fuites.length) console.log(`  FUITES : ${fuites.join(" ; ")}`);
  if (garde.length) console.log(`  Masqués à tort : ${garde.join(" ; ")}`);
  if (aDecider.length) console.log(`  À décider : ${aDecider.join(" ; ")}`);
  if (absents.length)
    console.log(`  Hors du texte (fichier ou métadonnées) : ${absents.join(" ; ")}`);
  const leaks = findLeaks(anon.masked, anon.items);
  if (leaks.length) console.log(`  Contrôle findLeaks : ${leaks.join(" ; ")}`);
  if (details) console.log(`  --- texte envoyé ---\n${anon.masked.replace(/^/gm, "  | ")}`);
}

console.log(`\nTotal : ${totalMasque}/${totalAttendu} données à masquer effectivement masquées.`);
