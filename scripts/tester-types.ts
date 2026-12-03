// Vérifie la détection automatique du type de document (guessDocType) : documents du corpus fictif
// (lus comme dans le Sas, OCR compris) et quelques textes d'exemple pour les types absents du corpus.
// Usage : npm run test:types

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guessDocType, scoreDocTypes } from "../src/lib/sas";
import { readDocument } from "../src/server/ocr";

const ROOT = join(import.meta.dirname, "..", "corpus-fictif");
const expected: Record<string, string> = {
  "contrats/contrat-travail-CDI.pdf": "contrat_travail",
  "contrats/contrat-travail-CDI.docx": "contrat_travail",
  "contrats/assurance-decennale-scan.pdf": "assurance",
  "devis/devis-D-2026-0142.pdf": "devis",
};
const verite = JSON.parse(readFileSync(join(ROOT, "verite-terrain.json"), "utf8")) as {
  documents: { fichier: string; type: string }[];
};
for (const d of verite.documents) if (d.type === "cv") expected[d.fichier] = "cv";

const examples: [string, string, string][] = [
  [
    "Facture F-2026-0310.pdf",
    "FACTURE N° F-2026-0310\nDésignation Qté Montant\nTotal HT 1 200,00\nTotal TTC 1 440,00\nNet à payer : 1 440,00 €\nDate d'échéance : 01/01/2027\nPénalités de retard : 3 fois le taux légal.",
    "facture",
  ],
  [
    "accord.pdf",
    "ACCORD DE CONFIDENTIALITÉ\nEntre la partie divulgatrice et la partie réceptrice.\nLes informations confidentielles comprennent…",
    "nda",
  ],
  [
    "AO-2026.pdf",
    "AVIS D'APPEL D'OFFRES\nRèglement de la consultation et cahier des charges joints.\nDate limite de remise des offres : 15/01/2027.\nCritères d'attribution : prix 40 %, valeur technique 60 %.",
    "appel_offres",
  ],
  [
    "avenant.docx",
    "AVENANT N° 1 AU CONTRAT DE TRAVAIL\nL'article 6 est modifié comme suit. Les autres clauses du contrat restent inchangées.",
    "avenant",
  ],
  [
    "notes.txt",
    "Compte rendu de la réunion d'équipe : planning de la semaine, commandes de vinyle, rangement de l'atelier.",
    "autre",
  ],
];

let ok = 0;
let total = 0;
const check = (label: string, name: string, text: string, want: string) => {
  const got = guessDocType(name, text);
  const top = scoreDocTypes(name, text)
    .slice(0, 2)
    .map((s) => `${s.type}:${s.score}`)
    .join(" ");
  total++;
  if (got === want) ok++;
  console.log(
    `${got === want ? "OK    " : "ERREUR"} ${label} -> ${got} (attendu ${want}) [${top}]`,
  );
};
for (const [file, want] of Object.entries(expected)) {
  const doc = await readDocument(new Uint8Array(readFileSync(join(ROOT, file))));
  check(file, file.split("/").pop()!, doc.text, want);
}
for (const [name, text, want] of examples) check(name, name, text, want);
console.log(`\n${ok}/${total} bien classés`);
if (ok !== total) process.exit(1);
