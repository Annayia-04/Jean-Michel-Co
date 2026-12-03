import { DEFAULT_KEEP, findLeaks, normalize, type Table } from "./pseudonymize";
import { PROMPTS } from "./sas";

// Contrôle unique de ce qui part vers une IA (règle 2 d'AGENTS.md, lot L1 de l'audit).
// Partie pure (sans base ni réseau), testable seule ; la lecture de la table est dans
// src/server/controle-sortie.ts.
//
// Chaque canal (document, demande libre, consigne tapée ou dictée, pièces jointes, nom de fichier,
// métadonnées) passe par `controlerSortie` avant l'envoi. Deux vérifications :
// - fuites : une valeur connue de la table de correspondance encore en clair. Toujours bloquant.
// - mots à vérifier : un mot qui ressemble à un nom propre sans être étiqueté. Bloquant pour les
//   textes saisis librement (demande, consigne), qui ne passent pas par la relecture ; la personne
//   les remplace par une étiquette, reformule, ou confirme un par un qu'ils ne sont pas confidentiels.
// Pas de repli : en cas de doute, rien ne part.

// Mots courants écrits avec une majuscule (titres, mois, sigles) : jamais signalés.
const COMMON = new Set(
  (
    "article articles annexe page paraphes madame monsieur président présidente directeur directrice gérant gérante " +
    "salarié salariée salariés employeur employeuse société client cliente assuré assureur courtier contrat avenant " +
    "devis facture total montant date fait lu approuvé bon accord désignation qté conditions prime franchise " +
    "lundi mardi mercredi jeudi vendredi samedi dimanche janvier février mars avril mai juin juillet août septembre " +
    "octobre novembre décembre code convention urssaf idcc tva ht ttc rcs siret siren iban cdi cdd bts bac pack office " +
    "excel word crm adv bat led pdf france français française europe euros entre et ci-après"
  )
    .split(" ")
    .map(normalize),
);

// Mots qui ressemblent à un nom propre (majuscule) sans avoir été étiquetés : c'est là que se
// cachent les oublis. La relecture les montre pour un contrôle d'un coup d'œil.
export function suspectWords(labeled: string, keep: string[]) {
  const kept = new Set(keep.map(normalize));
  const lower = new Set((labeled.match(/\p{Ll}[\p{L}'’-]+/gu) ?? []).map(normalize));
  const found = new Map<string, number>();
  for (const m of labeled.matchAll(
    /(?<![\p{L}[_])\p{Lu}[\p{L}'’-]{2,}(?:[ \t]+\p{Lu}[\p{L}'’-]{2,})*/gu,
  )) {
    const word = m[0];
    const at = m.index ?? 0;
    const before = labeled.slice(Math.max(0, at - 3), at);
    const lineStart = labeled.lastIndexOf("\n", at) + 1;
    const lineEnd = labeled.indexOf("\n", at);
    const line = labeled.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim();
    // Début de phrase, de ligne, de puce ou d'élément de liste : une majuscule normale.
    if (/(^|[.!?:»"(|•–-]\s*|\n\s*)$/.test(before) && !word.includes(" ")) continue;
    // Titres : « Article 9 - Confidentialité », ou longue ligne entièrement en majuscules (un nom
    // d'entreprise en majuscules, plus court, reste signalé).
    const isTitle = line === line.toUpperCase() && line.split(/\s+/).length >= 4;
    if (/^(?:article|titre|chapitre|annexe)\s+\d+/i.test(line) || isTitle) continue;
    const key = normalize(word);
    if (kept.has(key) || COMMON.has(key) || lower.has(key)) continue;
    if (key.split(" ").every((w) => COMMON.has(w) || lower.has(w) || kept.has(w))) continue;
    found.set(word, (found.get(word) ?? 0) + 1);
  }
  return [...found.keys()].slice(0, 30);
}

// Mots des demandes prêtes à l'emploi et nom de l'agence : écrits par nous, jamais confidentiels.
const MOTS_DES_DEMANDES = [
  ...DEFAULT_KEEP,
  ...PROMPTS.flatMap((p) => p.text.match(/\p{Lu}[\p{L}'’-]{2,}/gu) ?? []),
];

export type Canal = {
  // Nom affiché dans le message de blocage : « la demande », « le document »…
  nom: string;
  texte: string;
  // Textes saisis librement (demande, consigne) : les mots à vérifier bloquent aussi.
  verifierMots?: boolean;
  // Mots confirmés « non confidentiels » par la personne, ou déjà présents dans ce qui part.
  motsAcceptes?: string[];
};

export type Blocage = { canal: string; fuites: string[]; motsAVerifier: string[] };

export class SortieBloquee extends Error {
  constructor(readonly blocages: Blocage[]) {
    super(messageDeBlocage(blocages));
    this.name = "SortieBloquee";
  }

  get motsAVerifier() {
    return [...new Set(this.blocages.flatMap((b) => b.motsAVerifier))];
  }
}

function messageDeBlocage(blocages: Blocage[]) {
  const parties = blocages.map((b) => {
    const morceaux = [
      b.fuites.length ? `données connues en clair (${b.fuites.join(", ")})` : "",
      b.motsAVerifier.length ? `mots à vérifier (${b.motsAVerifier.join(", ")})` : "",
    ].filter(Boolean);
    return `${b.canal} : ${morceaux.join(" ; ")}`;
  });
  return `Envoi bloqué, rien n'est parti. ${parties.join(". ")}. Remplacez ces mots par une étiquette ([PERSONNE_1]…), reformulez, ou confirmez qu'ils ne sont pas confidentiels.`;
}

export function examinerSortie(canaux: Canal[], table: Table): Blocage[] {
  const blocages: Blocage[] = [];
  for (const c of canaux) {
    if (!c.texte.trim()) continue;
    const fuites = findLeaks(c.texte, table);
    const motsAVerifier = c.verifierMots
      ? suspectWords(c.texte, [...MOTS_DES_DEMANDES, ...(c.motsAcceptes ?? [])])
      : [];
    if (fuites.length || motsAVerifier.length)
      blocages.push({ canal: c.nom, fuites, motsAVerifier });
  }
  return blocages;
}
