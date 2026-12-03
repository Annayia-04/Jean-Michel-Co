import { detectNameTokens } from "./anonymize";

// Pseudonymisation générique (CV, contrats, devis) : chaque donnée qui identifie une personne ou
// une entreprise est remplacée par une étiquette numérotée ([PERSONNE_1], [ENTREPRISE_2]…).
// La table de correspondance étiquette -> vraie valeur reste sur la machine de l'utilisatrice ;
// elle est partagée d'un document à l'autre pour qu'une même entité garde la même étiquette.
// Module pur (sans accès disque) : utilisable côté serveur, dans les tests et dans le navigateur.

export const KINDS = [
  "PERSONNE",
  "ENTREPRISE",
  "ADRESSE",
  "EMAIL",
  "TELEPHONE",
  "LIEN",
  "SIRET",
  "SIREN",
  "TVA",
  "IBAN",
  "SECU",
  "DATE_NAISSANCE",
  "LIEU_NAISSANCE",
  "NATIONALITE",
  "SITUATION_FAMILIALE",
  "AGE",
  "IMMATRICULATION",
  "REFERENCE",
  "INITIALES",
  "AUTRE",
] as const;
export type Kind = (typeof KINDS)[number];

// surname : nom de famille trouvé seul dans un texte, étiqueté [PERSONNE_n_NOM] pour rester
// rattaché à la personne tout en étant restauré à l'identique.
export type Entry = {
  label: string;
  kind: Kind;
  value: string;
  variants: string[];
  surname?: string;
};
export type Table = { version: 1; entries: Entry[] };
export type Replacement = {
  label: string;
  kind: Kind;
  original: string;
  // Position dans le texte d'origine : sert à retrouver l'extrait qui prouve la décision.
  start: number;
  end: number;
};

export type PseudonymizeOptions = {
  // Termes ajoutés à la main lors de la relecture (personne ou entreprise oubliée).
  manual?: { kind: Kind; value: string }[];
  // Termes à ne jamais masquer, par exemple le nom de l'agence elle-même.
  keep?: string[];
  fileName?: string;
  metaAuthor?: string;
};

export const emptyTable = (): Table => ({ version: 1, entries: [] });

// Informations sensibles qui n'identifient personne à elles seules (« française », « célibataire ») :
// masquées là où une règle les trouve, mais jamais recherchées partout via la table.
const CONTEXT_ONLY = new Set<Kind>(["NATIONALITE", "SITUATION_FAMILIALE", "AGE"]);
export const DEFAULT_KEEP = ["Signarama"];

// ---------- Normalisation et motifs ----------

const ACCENTS: Record<string, string> = {
  a: "aàâäáã",
  e: "eéèêë",
  i: "iîïí",
  o: "oôöó",
  u: "uùûüú",
  c: "cç",
  y: "yÿ",
  n: "nñ",
};
const L = "\\p{L}\\p{N}";

export function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

const NUMERIC_KINDS = new Set<Kind>([
  "SIRET",
  "SIREN",
  "TVA",
  "IBAN",
  "SECU",
  "TELEPHONE",
  "IMMATRICULATION",
  "REFERENCE",
]);

// Clé d'identité d'une valeur : « 06 39 98 12 41 » = « +33 6 39 98 12 41 », « Léa » = « LEA ».
function keyOf(kind: Kind, value: string) {
  if (kind === "TELEPHONE") {
    const digits = value.replace(/\D/g, "").replace(/^(?:0033|33)/, "0");
    return `${kind}:${digits.startsWith("0") ? digits : `0${digits}`}`;
  }
  if (NUMERIC_KINDS.has(kind)) return `${kind}:${value.replace(/[^0-9a-z]/gi, "").toUpperCase()}`;
  return `${kind}:${normalize(value)}`;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Motif tolérant : casse, accents, espaces multiples et apostrophes droites ou courbes.
function flexPattern(term: string) {
  const body = [...normalize(term)]
    .map((ch) => {
      if (ACCENTS[ch]) return `[${ACCENTS[ch]}${ACCENTS[ch].toUpperCase()}]`;
      if (ch === " ") return "\\s+";
      if (ch === "'") return "['’]";
      return /\p{L}/u.test(ch) ? `[${ch}${ch.toUpperCase()}]` : escapeRegExp(ch);
    })
    .join("");
  return new RegExp(`(?<![${L}])${body}(?![${L}])`, "gu");
}

function luhn(digits: string) {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => {
    let n = Number(d);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  });
  return sum % 10 === 0;
}

// ---------- Règles de détection ----------

// canonical : valeur sous laquelle ranger le passage dans la table (nom complet pour un nom de
// famille trouvé seul), pour qu'il reçoive la même étiquette.
type Span = {
  start: number;
  end: number;
  kind: Kind;
  value: string;
  priority: number;
  canonical?: string | undefined;
};

const NAME = "[\\p{Lu}][\\p{L}'’-]+";
const NAME_SEQ = `${NAME}(?:[ \\t]+${NAME}){0,2}`;
const MONTHS =
  "janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre";
const DATE = `\\d{1,2}(?:er)?[\\s/.-]+(?:\\d{1,2}|${MONTHS})[\\s/.-]+\\d{2,4}`;
// Types de voie, avec ou sans majuscule (« rue », « Rue »).
const VOIE =
  "rue|avenue|av\\.|boulevard|bd|chemin|allée|allee|impasse|place|route|quai|cours|lotissement|résidence|residence|square|esplanade"
    .split("|")
    .map((w) => `[${w[0]}${w[0]!.toUpperCase()}]${w.slice(1)}`)
    .join("|");
const FORMES = "SAS|SASU|SARL|EURL|SA|SCI|SNC|SCOP";
// Mot d'un nom d'entreprise : majuscule initiale (ou chiffre), ou petit mot de liaison.
const CO_WORD = "(?:[\\p{Lu}0-9][\\p{L}0-9'’&.-]*|du|de|des|d'|d’|la|le|les|et|&)";
const CO_NAME = `[\\p{Lu}0-9][\\p{L}0-9'’&.-]*(?:[ \\t]+${CO_WORD}){0,5}`;
const CO_PREFIX =
  "Cabinet|Agence|Groupe|Imprimerie|Studio|Hôtel|Hotel|Mutuelle|Boulangerie|Garage|Atelier|Laboratoire|Clinique|Société|Ets|Établissements|Etablissements";

type Rule = {
  kind: Kind;
  pattern: RegExp;
  group?: number; // groupe capturé qui forme la valeur (0 par défaut : tout le motif)
  check?: (value: string, text: string, start: number) => boolean;
  priority?: number;
};

const before = (text: string, start: number, n = 25) => text.slice(Math.max(0, start - n), start);

const RULES: Rule[] = [
  { kind: "EMAIL", pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu, priority: 9 },
  {
    kind: "LIEN",
    pattern:
      /(?:https?:\/\/|www\.)\S+|(?:linkedin|github|facebook|instagram|tiktok|twitter|x)\.com\/\S*/giu,
    priority: 9,
  },
  {
    kind: "IBAN",
    pattern: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/gu,
    priority: 9,
  },
  { kind: "TVA", pattern: /\bFR[ ]?[0-9A-Z]{2}[ ]?\d{3}[ ]?\d{3}[ ]?\d{3}\b/gu, priority: 9 },
  {
    kind: "SECU",
    pattern:
      /(?<!\d)[12][ .]?\d{2}[ .]?\d{2}[ .]?(?:\d{2}|2[AB])[ .]?\d{3}[ .]?\d{3}(?:[ .]?\d{2})?(?!\d)/gu,
    priority: 8,
  },
  {
    kind: "SIRET",
    pattern: /(?<!\d)\d{3}[ ]?\d{3}[ ]?\d{3}[ ]?\d{5}(?!\d)/gu,
    check: (v, t, s) => luhn(v.replace(/\D/g, "")) || /siret/i.test(before(t, s)),
    priority: 8,
  },
  {
    kind: "SIREN",
    pattern: /(?<![\d ]\d|\d)\d{3}[ ]?\d{3}[ ]?\d{3}(?![ ]?\d)/gu,
    check: (v, t, s) => luhn(v.replace(/\D/g, "")) || /siren|rcs/i.test(before(t, s, 40)),
    priority: 7,
  },
  {
    kind: "TELEPHONE",
    pattern:
      /(?:(?:\+|00)33[\s.-]?(?:\(0\)[\s.-]?)?|(?<!\d)0)[1-9](?:[\s.-]?\d{2}){4}(?!\d)|\+\d{2,3}(?:[\s.-]?\d){8,12}/gu,
    priority: 7,
  },
  { kind: "IMMATRICULATION", pattern: /\b[A-Z]{2}-\d{3}-[A-Z]{2}\b/gu, priority: 7 },
  // Références de contrat, de police ou de dossier : CDV-2026-004718, MGS-34-55218.
  { kind: "REFERENCE", pattern: /\b[A-Z]{1,5}-\d{2,4}-\d{3,7}\b/gu, priority: 6 },
  {
    kind: "REFERENCE",
    pattern: /\bORIAS\b[^\n\d]{0,30}?(\d{2}[ ]?\d{3}[ ]?\d{3})/gu,
    group: 1,
    priority: 8,
  },
  {
    kind: "DATE_NAISSANCE",
    pattern: new RegExp(`(?:[Nn][ée]e?|[Nn][ée]\\(e\\))\\s+le\\s+(${DATE})`, "gu"),
    group: 1,
    priority: 6,
  },
  {
    kind: "DATE_NAISSANCE",
    pattern: new RegExp(`[Dd]ate\\s+de\\s+naissance\\s*:?\\s*(${DATE})`, "gu"),
    group: 1,
    priority: 6,
  },
  {
    kind: "LIEU_NAISSANCE",
    pattern: new RegExp(
      `(?:[Nn][ée]e?|[Nn][ée]\\(e\\))\\s+le\\s+${DATE}\\s+à\\s+(${NAME}(?:[ -]${NAME})*(?:\\s*\\(\\d{2,3}\\))?)`,
      "gu",
    ),
    group: 1,
    priority: 6,
  },
  {
    kind: "NATIONALITE",
    pattern: /[Nn]ationalit[ée]\s*:?\s*(?:de\s+)?(\p{L}[\p{L}-]+)/gu,
    group: 1,
    priority: 5,
  },
  {
    kind: "SITUATION_FAMILIALE",
    pattern:
      /(?<![\p{L}])(?:[Mm]ariée|[Mm]ariee|[Mm]arié|[Cc][ée]libataire|[Pp]acs[ée]e?|[Dd]ivorc[ée]e?|[Vv]euve|[Vv]euf)(?![\p{L}])(?:\s*,?\s*\d+\s+enfants?)?/gu,
    priority: 5,
  },
  { kind: "AGE", pattern: /[Ââ]g[ée]e?\s*(?:de)?\s*:?\s*\d{2}\s*ans/gu, priority: 5 },
  {
    // Âge isolé en haut du document (« 29 ans | »), sans toucher à « 3 ans d'expérience » plus bas.
    kind: "AGE",
    pattern:
      /(?<![\p{L}\p{N}])(?:1[6-9]|[2-6]\d)\s*ans(?![\p{L}])(?!\s*(?:d['’]|de\s|en\s|dans|chez|au\s|à\s|comme|minimum))/gu,
    check: (_v, t, s) => t.slice(0, s).split("\n").length <= 8,
    priority: 5,
  },
  {
    kind: "ADRESSE",
    pattern: new RegExp(
      `\\d{1,4}\\s*(?:bis|ter)?,?\\s+(?:${VOIE})\\s+[^,\\d|]{2,60}?(?=\\s*(?:,|\\||$|[ \\t]{2}|\\n\\s*\\n))(?:,\\s*(?:ZA|ZAC|ZI|BP|CS|Lieu-dit)(?![\\p{L}])[^,\\d]{0,40})?(?:,?\\s+\\d{5}\\s+${NAME}(?:[ -]${NAME})*)?`,
      "gu",
    ),
    priority: 6,
  },
  {
    kind: "ADRESSE",
    pattern: new RegExp(`(?<!\\d)\\d{5}\\s+${NAME}(?:[ -]${NAME})*`, "gu"),
    priority: 4,
  },
  {
    kind: "ADRESSE",
    pattern: new RegExp(`${NAME}(?:[ -]${NAME})*\\s*\\(\\d{5}\\)`, "gu"),
    priority: 4,
  },
  {
    kind: "PERSONNE",
    pattern: new RegExp(`(?<![\\p{L}])(?:M\\.|Mme|Mlle|Madame|Monsieur|Mr)\\s+(${NAME_SEQ})`, "gu"),
    group: 1,
    priority: 5,
  },
  {
    kind: "ENTREPRISE",
    pattern: new RegExp(
      `(?<![\\p{L}])(?:[Ll]a\\s+)?(?:[Ss]ociété|${FORMES})\\s+(${CO_NAME})`,
      "gu",
    ),
    group: 1,
    priority: 5,
  },
  {
    kind: "ENTREPRISE",
    pattern: new RegExp(`(${CO_NAME})\\s*\\(?(?:${FORMES})\\)?(?![\\p{L}])`, "gu"),
    group: 1,
    priority: 4,
  },
  {
    kind: "ENTREPRISE",
    pattern: new RegExp(
      `(?<![\\p{L}])(?:${CO_PREFIX})\\s+(?:${CO_WORD}[ \\t]+){0,2}[\\p{Lu}][\\p{L}'’&-]*(?:[ \\t]+${CO_WORD}){0,3}`,
      "gu",
    ),
    priority: 4,
  },
];

// Mots qui ne forment jamais à eux seuls un nom d'entreprise ou de personne.
const NOT_A_NAME = new Set(
  (
    "au le la les l' de du des et par en sous pour ci après ci-après président presidente gérant gerante salarié salarie salariée salariee employeur société societe sas sarl capital siège siege client cliente assuré assure assureur " +
    // Intitulés de rubriques (CV, formulaires) : jamais un nom de personne ou d'entreprise.
    "adresse adresses mail email e-mail courriel telephone tel portable mobile fixe nom noms prenom prenoms contact contacts coordonnees profil ville code postal date naissance lieu age nationalite permis linkedin site web internet situation familiale objet reference references signature page"
  ).split(" "),
);

// Valeur faite uniquement de mots génériques (« ADRESSE MAIL », « La Salariée ») : pas un nom.
function isGeneric(value: string) {
  return normalize(value)
    .split(/[\s-]+/)
    .every((w) => NOT_A_NAME.has(w));
}

// Les étiquettes déjà posées ([ADRESSE_1]…) ne comptent pas comme du texte : sinon une valeur
// comme « Adresse » serait « retrouvée » dans l'étiquette elle-même.
const LABEL_TEXT = /\[[A-Z]+(?:_[A-Z]+)*_\d+(?:_NOM)?\]/g;
const withoutLabels = (text: string) => text.replace(LABEL_TEXT, (m) => " ".repeat(m.length));
const LINKS = /(?:[ \t]+(?:du|de|des|d'|d’|la|le|les|et|&))+$/u;

function cleanValue(kind: Kind, raw: string) {
  let v = raw.trim().replace(/[,;:.]+$/u, "");
  if (kind === "ENTREPRISE" || kind === "PERSONNE") v = v.replace(LINKS, "").trim();
  return v;
}

// Valeur laissée en clair : égale à un terme décoché par l'utilisatrice, ou contenant le nom de
// l'agence (DEFAULT_KEEP). Surtout pas « contient un terme décoché » : décocher « Montpellier »
// laisserait sinon en clair « 15 rue Saint-Guilhem, 34000 Montpellier ».
const brand = DEFAULT_KEEP.map(normalize);
function isKept(value: string, kept: string[]) {
  const v = normalize(value);
  return kept.includes(v) || brand.some((b) => v.includes(b));
}

function collect(text: string, keep: string[]): Span[] {
  const spans: Span[] = [];
  const kept = keep.map(normalize);
  for (const rule of RULES) {
    const re = new RegExp(
      rule.pattern.source,
      rule.pattern.flags.includes("d") ? rule.pattern.flags : `${rule.pattern.flags}d`,
    );
    for (const m of text.matchAll(re)) {
      const g = rule.group ?? 0;
      const raw = m[g];
      const idx = m.indices?.[g];
      if (!raw || !idx) continue;
      const value = cleanValue(rule.kind, raw);
      // « La Salariée », « le Président » : uniquement des mots génériques, pas un nom.
      if (value.length < 2 || isGeneric(value)) continue;
      if (isKept(value, kept)) continue;
      const start = idx[0] + Math.max(0, raw.indexOf(value));
      if (rule.check && !rule.check(value, text, start)) continue;
      spans.push({
        start,
        end: start + value.length,
        kind: rule.kind,
        value,
        priority: rule.priority ?? 1,
      });
    }
  }
  return spans;
}

const looksLikeName = (s: string) => {
  const words = s.trim().split(/\s+/);
  return (
    words.length >= 2 && words.length <= 4 && words.every((w) => /^\p{Lu}[\p{L}'’-]+$/u.test(w))
  );
};

// Noms de personnes trouvés hors des règles : en-tête de CV (« LÉA FONTANEL »), auteur du fichier
// (« Camille FERRAND ») et e-mail de la forme prenom.nom@ retrouvé en clair dans le texte.
// Mots qui font d'un en-tête un nom d'entreprise et non de personne (« CÉVENNES ASSURANCES MUTUELLES »).
const COMPANY_WORDS =
  /(?<![\p{L}])(?:assurances?|mutuelles?|soci[ée]t[ée]|sarl|sas|sasu|eurl|groupe|cabinet|agence|imprimerie|banque|boulangerie|garage|atelier|studio|h[ôo]tel|laboratoire|clinique|signal[ée]tique|services?|conseil|immobili[eè]re?)(?![\p{L}])/iu;

function collectNames(
  text: string,
  fileName: string,
  metaAuthor: string,
): { kind: Kind; value: string }[] {
  const out: { kind: Kind; value: string }[] = [];
  const { header } = detectNameTokens(text, fileName, metaAuthor);
  if (header)
    out.push({ kind: COMPANY_WORDS.test(header) ? "ENTREPRISE" : "PERSONNE", value: header });
  if (looksLikeName(metaAuthor))
    out.push({
      kind: COMPANY_WORDS.test(metaAuthor) ? "ENTREPRISE" : "PERSONNE",
      value: metaAuthor.trim(),
    });
  for (const m of text.matchAll(/([\p{L}-]+)[._]([\p{L}-]+)@/gu)) {
    for (const pair of [`${m[1]} ${m[2]}`, `${m[2]} ${m[1]}`]) {
      const found = text.match(flexPattern(pair))?.[0];
      if (found && looksLikeName(found)) out.push({ kind: "PERSONNE", value: found });
    }
  }
  return out;
}

function initialsOf(name: string) {
  const parts = name.split(/[\s-]+/).filter((p) => /^\p{Lu}/u.test(p));
  return parts.length >= 2 ? `${parts.map((p) => p[0]).join(".")}.` : null;
}

// ---------- Table de correspondance ----------

function findEntry(table: Table, kind: Kind, value: string) {
  const k = keyOf(kind, value);
  return table.entries.find(
    (e) => e.kind === kind && [e.value, ...e.variants].some((v) => keyOf(kind, v) === k),
  );
}

function getOrCreate(table: Table, kind: Kind, raw: string): Entry {
  // Valeur rangée sur une seule ligne (une adresse coupée par un retour à la ligne dans le PDF).
  const value = raw.replace(/\s+/g, " ").trim();
  const found = findEntry(table, kind, value);
  if (found) {
    if (!found.variants.includes(value) && found.value !== value) found.variants.push(value);
    return found;
  }
  const n = table.entries.filter((e) => e.kind === kind).length + 1;
  const entry: Entry = { label: `${kind}_${n}`, kind, value, variants: [] };
  table.entries.push(entry);
  return entry;
}

// ---------- Pseudonymisation, restauration, contrôle ----------

export type PseudonymizeResult = { text: string; replacements: Replacement[]; leaks: string[] };

export function pseudonymize(
  text: string,
  table: Table,
  options: PseudonymizeOptions = {},
): PseudonymizeResult {
  const keep = [...DEFAULT_KEEP, ...(options.keep ?? [])];
  const spans = collect(text, keep);

  // Valeurs à rechercher partout dans le texte : entités trouvées par les règles, noms d'en-tête,
  // termes manuels, et tout ce que la table connaît déjà (cohérence d'un document à l'autre).
  type Wanted = {
    kind: Kind;
    value: string;
    capitalOnly?: boolean;
    canonical?: string | undefined;
  };
  const propagate: Wanted[] = [];
  for (const found of collectNames(text, options.fileName ?? "", options.metaAuthor ?? "")) {
    if (!isGeneric(found.value)) propagate.push(found);
  }
  for (const m of options.manual ?? []) propagate.push(m);
  for (const s of spans) if (s.kind === "PERSONNE" || s.kind === "ENTREPRISE") propagate.push(s);
  for (const e of table.entries) {
    if (CONTEXT_ONLY.has(e.kind)) continue;
    // Entrée générique enregistrée par une version précédente (« ADRESSE ») : ignorée.
    for (const v of [e.value, ...e.variants])
      if (!isGeneric(v)) propagate.push({ kind: e.kind, value: v });
  }

  // Pour chaque personne : nom de famille seul (avec majuscule, même étiquette que le nom complet)
  // et initiales (« O.C. »).
  for (const p of propagate.filter((x) => x.kind === "PERSONNE" && !x.capitalOnly)) {
    const parts = p.value.split(/\s+/);
    const last = parts[parts.length - 1];
    if (parts.length >= 2 && last && last.length >= 4 && !NOT_A_NAME.has(normalize(last))) {
      propagate.push({ kind: "PERSONNE", value: last, capitalOnly: true, canonical: p.value });
    }
    const ini = initialsOf(p.value);
    if (ini) propagate.push({ kind: "INITIALES", value: ini, capitalOnly: true });
  }

  const kept = keep.map(normalize);
  for (const p of propagate) {
    if (p.value.length < 2 || kept.includes(normalize(p.value))) continue;
    const re =
      p.kind === "INITIALES"
        ? new RegExp(
            `(?<![\\p{L}])${p.value
              .split(".")
              .filter(Boolean)
              .map((c) => escapeRegExp(c))
              .join("\\.\\s?")}\\.(?![\\p{L}])`,
            "gu",
          )
        : flexPattern(p.value);
    for (const m of text.matchAll(re)) {
      if (p.capitalOnly && !/^\p{Lu}/u.test(m[0])) continue;
      const start = m.index ?? 0;
      spans.push({
        start,
        end: start + m[0].length,
        kind: p.kind,
        value: m[0],
        priority: 3,
        canonical: p.canonical,
      });
    }
  }

  // Chevauchements : on garde le passage le plus long, puis la règle la plus prioritaire.
  spans.sort(
    (a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || b.priority - a.priority,
  );
  const chosen: Span[] = [];
  for (const s of spans) {
    const last = chosen[chosen.length - 1];
    if (last && s.start < last.end) {
      if (s.end - s.start > last.end - last.start && s.start === last.start)
        chosen[chosen.length - 1] = s;
      continue;
    }
    chosen.push(s);
  }

  let out = "";
  let cursor = 0;
  const replacements: Replacement[] = [];
  for (const s of chosen) {
    // Nom de famille seul : rangé sous le nom complet, sans devenir une variante cherchée partout.
    const entry = s.canonical
      ? getOrCreate(table, s.kind, s.canonical)
      : getOrCreate(table, s.kind, s.value);
    let label = entry.label;
    if (s.canonical) {
      entry.surname ??= s.value;
      label = `${entry.label}_NOM`;
    }
    out += text.slice(cursor, s.start) + `[${label}]`;
    cursor = s.end;
    replacements.push({ label, kind: s.kind, original: s.value, start: s.start, end: s.end });
  }
  out += text.slice(cursor);
  return { text: out, replacements, leaks: findLeaks(out, table) };
}

// Remet les vraies valeurs à la place des étiquettes dans la réponse de l'IA.
// Tolère « [ PERSONNE_1 ] » ou « [personne_1] » ; une étiquette inconnue est laissée telle quelle.
export function restore(text: string, table: Table) {
  const byLabel = new Map(table.entries.map((e) => [e.label, e]));
  return text.replace(
    /\[\s*([A-Za-z]+(?:_[A-Za-z]+)*_\d+)(_NOM)?\s*\]/g,
    (m, label: string, nom?: string) => {
      const entry = byLabel.get(label.toUpperCase());
      if (!entry) return m;
      return nom ? (entry.surname ?? entry.value) : entry.value;
    },
  );
}

// Contrôle final avant envoi : aucune valeur connue de la table ne doit subsister dans le texte.
// Coordonnées encore en clair dans un texte qui va partir, qu'elles soient connues de la table ou
// non (une adresse tapée dans une demande libre ne l'est pas) : e-mail, téléphone, IBAN. Ne renvoie
// que le type et le nombre, jamais la valeur, pour qu'aucun message ni journal ne la reproduise.
const KINDS_COORDONNEES = new Set<Kind>(["EMAIL", "TELEPHONE", "IBAN"]);
export function coordonneesEnClair(labeled: string): { kind: Kind; nombre: number }[] {
  const text = withoutLabels(labeled);
  const compte = new Map<Kind, number>();
  for (const s of collect(text, [])) {
    if (KINDS_COORDONNEES.has(s.kind)) compte.set(s.kind, (compte.get(s.kind) ?? 0) + 1);
  }
  return [...compte].map(([kind, nombre]) => ({ kind, nombre }));
}

export function findLeaks(labeled: string, table: Table) {
  const text = withoutLabels(labeled);
  const leaks = new Set<string>();
  for (const e of table.entries) {
    if (CONTEXT_ONLY.has(e.kind)) continue;
    for (const v of [e.value, ...e.variants]) {
      if (v.length < 3 || isGeneric(v)) continue;
      const re = e.kind === "INITIALES" ? new RegExp(escapeRegExp(v), "u") : flexPattern(v);
      for (const m of text.matchAll(new RegExp(re.source, re.flags.replace("g", "") + "g"))) {
        if (e.kind === "PERSONNE" && !v.includes(" ") && !/^\p{Lu}/u.test(m[0])) continue;
        leaks.add(m[0]);
      }
    }
  }
  return [...leaks];
}
