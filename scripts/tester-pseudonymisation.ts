// Teste le moteur de pseudonymisation (src/lib/pseudonymize.ts) sur tout le corpus fictif, avec
// une table partagée entre les documents (comme chez l'utilisatrice) :
// - données à masquer réellement masquées, termes à garder intacts ;
// - même étiquette pour une même entité d'un document à l'autre ;
// - restauration : le texte restauré redonne le texte d'origine.
// La table reste en mémoire : rien n'est écrit sur le disque.
// Usage : npm run test:pseudonymisation  (options --details, --type=cv|contrat_travail|devis)

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { emptyTable, normalize, pseudonymize, restore, findLeaks } from "../src/lib/pseudonymize";
import { readDocument as readCv } from "../src/server/ocr";

type Sensible = { valeur: string; categorie: string; politique: string };
type Doc = {
  fichier: string;
  type: string;
  format: string;
  sensibles: Sensible[];
  aGarder: string[];
};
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
let fuitesTotal = 0;
// Valeurs attendues absentes du texte extrait (OCR incomplet, lecture partielle) : elles comptent
// dans le dénominateur. Une valeur mal lue par l'OCR n'est ni masquée ni détectable par ce test :
// elle doit être vue, pas sortie du calcul.
let nonLusTotal = 0;
let nomFichierTotal = 0;
// Parmi les non retrouvées, celles d'un document lu par OCR : une valeur mal reconnue peut partir
// déformée sans être détectée. Celles-là font échouer le test ; les autres (valeur seulement dans
// le nom du fichier ou les métadonnées, inconnue de la table) sont comptées et affichées.
let nonLusOcrTotal = 0;
const illisibles: string[] = [];

for (const doc of verite.documents.filter((d) => !filtre || d.type === filtre)) {
  const fileName = doc.fichier.split("/").pop()!;
  const lu = await readCv(new Uint8Array(await readFile(join(ROOT, doc.fichier))));
  console.log(`\n=== ${doc.fichier}`);
  if (!lu.readable) {
    const attendus = doc.sensibles.filter((s) => !HORS_TEXTE.has(s.categorie)).length;
    console.log(
      `  ILLISIBLE : aucun texte exploitable, même par OCR (${attendus} valeur(s) attendue(s) non vérifiée(s)).`,
    );
    illisibles.push(doc.fichier);
    attenduTotal += attendus;
    nonLusTotal += attendus;
    continue;
  }
  if ("truncated" in lu && lu.truncated)
    console.log("  Lecture incomplète : trop de pages à lire par OCR.");
  const res = pseudonymize(lu.text, table, { fileName, metaAuthor: lu.author });
  sorties.set(doc.fichier, res.text);
  const original = normalize(lu.text);
  const sortie = normalize(res.text);

  // Dans un contrat ou un devis, « à décider » est masqué ; dans un CV, c'est une politique à valider.
  const aMasquer = doc.sensibles.filter(
    (s) =>
      !HORS_TEXTE.has(s.categorie) &&
      (s.politique === "masquer" || (doc.type !== "cv" && s.politique === "a_decider")),
  );
  const fuites: string[] = [];
  const nonLus: string[] = [];
  const attendu = aMasquer.length;
  let dansNomFichier = 0;
  for (const s of aMasquer) {
    if (!original.includes(normalize(s.valeur))) {
      // Présente seulement dans le nom du fichier (qui ne part jamais vers l'IA) : comptée, et
      // vérifiée connue de la table, pour être bloquée si elle apparaissait ailleurs.
      if (normalize(fileName).includes(normalize(s.valeur)) && findLeaks(s.valeur, table).length) {
        dansNomFichier++;
        continue;
      }
      nonLus.push(`[${s.categorie}]`);
      continue;
    }
    if (sortie.includes(normalize(s.valeur))) fuites.push(`${s.valeur} [${s.categorie}]`);
  }
  const tort = doc.aGarder.filter(
    (g) => original.includes(normalize(g)) && !sortie.includes(normalize(g)),
  );
  const restaure = restore(res.text, table);
  const restaurationOk = normalize(restaure) === original;

  attenduTotal += attendu;
  masqueTotal += attendu - fuites.length - nonLus.length;
  nomFichierTotal += dansNomFichier;
  if (lu.ocr) nonLusOcrTotal += nonLus.length;
  fuitesTotal += fuites.length;
  nonLusTotal += nonLus.length;
  tortTotal += tort.length;
  if (!restaurationOk) echecsRestauration++;
  console.log(
    `  Masqués : ${attendu - fuites.length - nonLus.length}/${attendu}${dansNomFichier ? ` (dont ${dansNomFichier} dans le nom du fichier seulement, connue(s) de la table)` : ""}${nonLus.length ? ` (${nonLus.length} non retrouvé(s) dans le texte lu)` : ""}  |  étiquettes posées : ${res.replacements.length}  |  restauration : ${restaurationOk ? "OK" : "ÉCHEC"}`,
  );
  if (fuites.length) console.log(`  FUITES : ${fuites.join(" ; ")}`);
  if (nonLus.length)
    console.log(
      `  NON RETROUVÉS dans le texte extrait (lecture ou OCR incomplets) : ${nonLus.join(" ")}`,
    );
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
  const entree = table.entries.find((e) =>
    [e.value, ...e.variants].some((v) => normalize(v) === normalize(p.valeur)),
  );
  const docs = p.documents.filter((d) => sorties.has(d));
  const sans = entree ? docs.filter((d) => !sorties.get(d)!.includes(`[${entree.label}]`)) : docs;
  if (!entree || sans.length) incoherences++;
  console.log(
    `  ${p.valeur} -> ${entree ? `[${entree.label}]` : "aucune étiquette"}${sans.length ? `, absente de : ${sans.join(", ")}` : ` dans les ${docs.length} documents lus`}`,
  );
}

console.log(`\n=== Table : ${table.entries.length} entrées`);
if (details)
  for (const e of table.entries)
    console.log(
      `  [${e.label}] = ${e.value}${e.variants.length ? ` (${e.variants.join(" | ")})` : ""}`,
    );
console.log(
  `\nTotal : ${masqueTotal}/${attenduTotal} masqués (dont ${nomFichierTotal} dans le nom du fichier seulement ; ${nonLusTotal} non retrouvé(s) dans le texte lu dont ${nonLusOcrTotal} après OCR, ${illisibles.length} document(s) illisible(s)), ${fuitesTotal} fuite(s), ${tortTotal} masqué(s) à tort, ${incoherences} incohérence(s) d'étiquette, ${echecsRestauration} échec(s) de restauration.`,
);

// Code de sortie : tout écart fait échouer la commande (et la CI). Un « masqué à tort » n'est pas
// une fuite mais une perte d'information pour l'IA : il fait aussi échouer, pour être vu.
const echec =
  fuitesTotal + nonLusOcrTotal + illisibles.length + tortTotal + incoherences + echecsRestauration >
  0;
console.log(echec ? "\nÉCHEC : voir les lignes ci-dessus." : "\nTout est conforme.");
process.exit(echec ? 1 : 0);
