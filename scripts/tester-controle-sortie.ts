// Teste le contrôle commun avant envoi à l'IA (src/lib/controle-sortie.ts) sur le corpus fictif,
// sans base ni IA : la table de correspondance est construite en mémoire à partir du corpus.
// - les demandes prêtes à l'emploi ne sont jamais bloquées (pas de faux blocage) ;
// - une demande qui cite une valeur connue de la table est bloquée (fuite) ;
// - une demande qui cite un nom inconnu est bloquée (mot à vérifier), sauf si la personne l'a confirmé ;
// - chaque document du corpus, une fois étiqueté, passe le contrôle de fuite.
// Rien n'est écrit sur le disque. Usage : npm run test:controle-sortie

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { examinerSortie, suspectWords } from "../src/lib/controle-sortie";
import { emptyTable, pseudonymize } from "../src/lib/pseudonymize";
import { PROMPTS } from "../src/lib/sas";
import { readDocument } from "../src/server/ocr";

const ROOT = join(import.meta.dirname, "..", "corpus-fictif");
const verite = JSON.parse(await readFile(join(ROOT, "verite-terrain.json"), "utf8")) as {
  documents: { fichier: string }[];
};

const table = emptyTable();
const etiquetes: string[] = [];
for (const doc of verite.documents) {
  const lu = await readDocument(new Uint8Array(await readFile(join(ROOT, doc.fichier))));
  if (!lu.readable) continue;
  const fileName = doc.fichier.split("/").pop()!;
  etiquetes.push(pseudonymize(lu.text, table, { fileName, metaAuthor: lu.author }).text);
}

let echecs = 0;
function verifier(nom: string, ok: boolean, detail = "") {
  if (!ok) echecs++;
  console.log(`${ok ? "OK  " : "ÉCHEC"} ${nom}${detail ? ` (${detail})` : ""}`);
}
const demande = (texte: string, motsAcceptes: string[] = []) =>
  examinerSortie([{ nom: "La demande", texte, verifierMots: true, motsAcceptes }], table);

// 1. Demandes prêtes à l'emploi : jamais bloquées.
const bloquees = PROMPTS.filter((p) => demande(p.text).length > 0).map((p) => p.id);
verifier(
  `${PROMPTS.length} demandes prêtes à l'emploi acceptées`,
  bloquees.length === 0,
  bloquees.join(", "),
);

// 2. Valeur connue de la table citée dans la demande : bloquée comme fuite.
const connues = table.entries.filter((e) => e.kind === "PERSONNE" || e.kind === "ENTREPRISE");
const nonBloquees = connues.filter(
  (e) => !demande(`Compare avec le contrat de ${e.value}.`).some((b) => b.fuites.length > 0),
);
verifier(
  `${connues.length} personnes et entreprises connues bloquées dans une demande`,
  connues.length > 0 && nonBloquees.length === 0,
  nonBloquees.map((e) => e.label).join(", "),
);

// 3. Nom inconnu de la table : mot à vérifier, levé une fois confirmé.
const inconnu = "Compare ce contrat avec celui de Jeanne Exemple, signé en mars.";
verifier(
  "nom inconnu signalé comme mot à vérifier",
  demande(inconnu).some((b) => b.motsAVerifier.includes("Jeanne Exemple")),
);
verifier(
  "mot confirmé non confidentiel : envoi accepté",
  demande(inconnu, ["Jeanne Exemple"]).length === 0,
);

// 4. Documents étiquetés du corpus : aucune fuite connue.
const fuites = etiquetes.filter(
  (t) => examinerSortie([{ nom: "Le document", texte: t }], table).length > 0,
);
verifier(
  `${etiquetes.length} documents étiquetés sans fuite`,
  fuites.length === 0,
  `${fuites.length} en fuite`,
);

// Information : documents où la relecture demandera de traiter des mots à vérifier (E1).
const aTraiter = etiquetes.map((t) => suspectWords(t, []).length).filter((n) => n > 0);
console.log(
  `\nInfo : ${aTraiter.length}/${etiquetes.length} documents avec des mots à vérifier à la relecture (${aTraiter.reduce((a, b) => a + b, 0)} mots au total).`,
);

console.log(echecs ? `\n${echecs} échec(s).` : "\nTout est conforme.");
process.exit(echecs ? 1 : 0);
