// Teste le moteur de pseudonymisation (src/lib/pseudonymize.ts) sur tout le corpus fictif, avec
// une table partagée entre les documents (comme chez l'utilisatrice) :
// - données à masquer réellement masquées, termes à garder intacts ;
// - même étiquette pour une même entité d'un document à l'autre ;
// - restauration : le texte restauré redonne le texte d'origine.
// La table reste en mémoire : rien n'est écrit sur le disque.
// Usage : npm run test:pseudonymisation  (options --details, --type=cv|contrat_travail|devis)

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { emptyTable, normalize, pseudonymize, restore } from "../src/lib/pseudonymize";
import { readDocument as readCv } from "../src/server/ocr";

type Sensible = { valeur: string; categorie: string; politique: string };
type Doc = { fichier: string; type: string; format: string; sensibles: Sensible[]; aGarder: string[] };
type Partagee = { valeur: string; categorie: string; documents: string[] };

const ROOT = join(import.meta.dirname, "..", "corpus-fictif");
const details = process.argv.includes("--details");
const filtre = process.argv.find((a) => a.startsWith("--type="))?.slice(7);
const HORS_TEXTE = new Set(["metadonnee", "signature", "logo"]);

const verite = JSON.parse(await readFile(join(ROOT, "verite-terrain.json"), "utf8")) as {
  documents: Doc[];
  entitesPartagees: Partagee[];
};
const table = emptyTable();
const sorties = new Map<string, string>();
let attenduTotal = 0;
let masqueTotal = 0;
let tortTotal = 0;
let echecsRestauration = 0;

for (const doc of verite.documents.filter((d) => !filtre || d.type === filtre)) {
  const fileName = doc.fichier.split("/").pop()!;
  const lu = await readCv(new Uint8Array(await readFile(join(ROOT, doc.fichier))));
  console.log(`\n=== ${doc.fichier}`);
  if (!lu.readable) {
    console.log("  Scan sans texte : OCR nécessaire (étape 3).");
    continue;
  }
  const res = pseudonymize(lu.text, table, { fileName, metaAuthor: lu.author });
  sorties.set(doc.fichier, res.text);
  const original = normalize(lu.text);
  const sortie = normalize(res.text);

  // Dans un contrat ou un devis, « à décider » est masqué ; dans un CV, c'est une politique à valider.
  const aMasquer = doc.sensibles.filter(
    (s) => !HORS_TEXTE.has(s.categorie) && (s.politique === "masquer" || (doc.type !== "cv" && s.politique === "a_decider")),
  );
  const fuites: string[] = [];
  let attendu = 0;
  for (const s of aMasquer) {
    if (!original.includes(normalize(s.valeur))) continue;
    attendu++;
    if (sortie.includes(normalize(s.valeur))) fuites.push(`${s.valeur} [${s.categorie}]`);
  }
  const tort = doc.aGarder.filter((g) => original.includes(normalize(g)) && !sortie.includes(normalize(g)));
  const restaure = restore(res.text, table);
  const restaurationOk = normalize(restaure) === original;

  attenduTotal += attendu;
  masqueTotal += attendu - fuites.length;
  tortTotal += tort.length;
  if (!restaurationOk) echecsRestauration++;
  console.log(`  Masqués : ${attendu - fuites.length}/${attendu}  |  étiquettes posées : ${res.replacements.length}  |  restauration : ${restaurationOk ? "OK" : "ÉCHEC"}`);
  if (fuites.length) console.log(`  FUITES : ${fuites.join(" ; ")}`);
  if (tort.length) console.log(`  MASQUÉS À TORT : ${tort.join(" ; ")}`);
  if (res.leaks.length) console.log(`  Contrôle de fuite : ${res.leaks.join(" ; ")}`);
  if (doc.type === "cv") {
    const aDecider = doc.sensibles
      .filter((s) => s.politique === "a_decider" && original.includes(normalize(s.valeur)))
      .map((s) => `${s.valeur} : ${sortie.includes(normalize(s.valeur)) ? "en clair" : "masqué"}`);
    if (aDecider.length) console.log(`  À décider : ${aDecider.join(" ; ")}`);
  }
  if (!restaurationOk) {
    const a = restaure.split("\n");
    const b = lu.text.split("\n");
    const i = a.findIndex((l, k) => normalize(l) !== normalize(b[k] ?? ""));
    console.log(`  Première différence : « ${a[i]} » au lieu de « ${b[i]} »`);
  }
  if (details) console.log(`  --- texte envoyé à l'IA ---\n${res.text.replace(/^/gm, "  | ")}`);
}

console.log("\n=== Cohérence entre documents");
let incoherences = 0;
for (const p of verite.entitesPartagees) {
  const entree = table.entries.find((e) => [e.value, ...e.variants].some((v) => normalize(v) === normalize(p.valeur)));
  const docs = p.documents.filter((d) => sorties.has(d));
  const sans = entree ? docs.filter((d) => !sorties.get(d)!.includes(`[${entree.label}]`)) : docs;
  if (!entree || sans.length) incoherences++;
  console.log(`  ${p.valeur} -> ${entree ? `[${entree.label}]` : "aucune étiquette"}${sans.length ? `, absente de : ${sans.join(", ")}` : ` dans les ${docs.length} documents lus`}`);
}

console.log(`\n=== Table : ${table.entries.length} entrées`);
if (details) for (const e of table.entries) console.log(`  [${e.label}] = ${e.value}${e.variants.length ? ` (${e.variants.join(" | ")})` : ""}`);
console.log(
  `\nTotal : ${masqueTotal}/${attenduTotal} masqués, ${tortTotal} masqué(s) à tort, ${incoherences} incohérence(s) d'étiquette, ${echecsRestauration} échec(s) de restauration.`,
);
