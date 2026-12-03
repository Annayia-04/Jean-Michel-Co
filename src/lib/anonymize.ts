import type { CandidateIdentity, MaskedItem } from "./candidate-types";

// Anonymisation des CV, exécutée sur le serveur AVANT tout envoi à l'IA.
// Couches : 1) motifs (e-mails, téléphones, liens, adresses, dates de naissance…),
// 2) nom du candidat (en-tête du CV, nom du fichier, e-mail, métadonnées PDF),
// 3) informations sensibles (âge, nationalité, situation familiale, personnes citées),
// 4) relecture humaine dans l'interface : termes supplémentaires (applyManualTerms) et éléments
//    masqués à tort, rétablis en clair (restoreMasking).

const L = "\\p{L}\\p{N}";
const before = `(?<![${L}])`;
const after = `(?![${L}])`;

const VARIANTS: Record<string, string> = {
  a: "aàâäáã",
  e: "eéèêë",
  i: "iîïí",
  o: "oôöó",
  u: "uùûüú",
  c: "cç",
  y: "yÿ",
  n: "nñ",
};

export function normalize(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Motif insensible à la casse et aux accents, limité aux mots entiers.
function wordPattern(term: string) {
  const body = [...normalize(term)]
    .map((ch) => (VARIANTS[ch] ? `[${VARIANTS[ch]}]` : /\s/.test(ch) ? "\\s+" : escapeRegExp(ch)))
    .join("");
  return new RegExp(`${before}${body}${after}`, "giu");
}

// Mots qui ne peuvent pas être un nom de personne (titres de rubriques, métiers, mots du nom de fichier…).
const STOP = new Set(
  (
    "cv curriculum vitae resume candidature candidat candidate lettre motivation auxiliaire puericulture " +
    "puericultrice educatrice educateur jeunes jeune enfants enfant agent agente petite enfance cap aepe " +
    "de du des la le les et en au aux profil experience experiences professionnelle professionnelles " +
    "formation formations competences competence diplome diplomes diplomee contact coordonnees permis " +
    "francais anglais espagnol creche creches multi accueil assistante maternelle infirmiere directrice " +
    "directeur adjointe adjoint mme madame monsieur mr mlle final finale version new nouveau scan pdf doc " +
    "page rue avenue boulevard references loisirs langues objectif stage stagiaire centre interets " +
    "informatique benevolat etudes janvier fevrier mars avril mai juin juillet aout septembre octobre " +
    "novembre decembre present actuel actuellement bac pro brevet diplome etat de mon ma mes " +
    "aesh avs atsem aes eje deaes deap deeje bafa bafd psc1 sst exemple modele canva docx odt " +
    // Vocabulaire des postes de Signarama et des CV qui y répondent.
    "assistant commerciale commercial commerciaux administrative administratif administration " +
    "vente ventes adv conseiller conseillere receptionniste secretaire medicale magasinier cariste " +
    "vendeur vendeuse hotesse accueil agence communication impression imprimerie signaletique " +
    "enseigne enseignes enseigniste poseur poseuse pose technicien technicienne production graphiste " +
    "print chargee charge bts ndrc gpme sam pme licence professionnelle commerce distribution " +
    "parcours candidature confirme confirmee junior senior alternance alternant alternante"
  ).split(/\s+/),
);

const isNameWord = (w: string) =>
  w.length >= 2 && /^[\p{Lu}][\p{L}'’-]*$/u.test(w) && !STOP.has(normalize(w));

function splitWords(s: string) {
  return s.split(/[^\p{L}'’-]+/u).filter((w) => w.length >= 2);
}

type Detection = { tokens: string[]; header?: string | undefined };

export function detectNameTokens(text: string, fileName = "", metaAuthor = ""): Detection {
  const lines = text
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 8);

  // En-tête : une ligne de 2 à 4 mots commençant tous par une majuscule (ex. « Marie DUPONT »).
  let header: string | undefined;
  for (const line of lines.slice(0, 5)) {
    const words = line.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && !/\d|@/.test(line) && words.every(isNameWord)) {
      header = line;
      break;
    }
  }

  const tokens = new Set<string>(header ? header.split(/\s+/) : []);

  // Autres indices : acceptés seulement s'ils apparaissent aussi en haut du CV (évite de masquer « auxiliaire »…).
  const top = normalize(lines.join(" "));
  const emailLocal = text.match(/[\w.+-]+@/)?.[0].slice(0, -1) ?? "";
  const hints = [
    ...splitWords(fileName.replace(/\.(?:pdf|docx?|odt)$/i, "")),
    ...emailLocal.split(/[._\-+\d]+/),
    ...splitWords(metaAuthor),
  ];
  for (const hint of hints) {
    if (hint.length < 2 || STOP.has(normalize(hint))) continue;
    if (new RegExp(`(^|[^a-z])${escapeRegExp(normalize(hint))}([^a-z]|$)`).test(top)) {
      const inText = lines.join(" ").match(wordPattern(hint))?.[0];
      if (inText) tokens.add(inText);
    }
  }

  // E-mail de la forme prenom.nom@ : le nom est cherché dans tout le texte (pied de page,
  // signature), seulement sous la forme « Prénom Nom » ou « Nom Prénom », pour éviter les faux positifs.
  const parts = emailLocal
    .split(/[._\-+\d]+/)
    .filter((p) => p.length >= 2 && !STOP.has(normalize(p)));
  if (parts.length === 2) {
    const [a, b] = parts as [string, string];
    for (const pair of [`${a} ${b}`, `${b} ${a}`]) {
      const found = text.match(wordPattern(pair))?.[0];
      if (found && found.split(/\s+/).every(isNameWord))
        found.split(/\s+/).forEach((t) => tokens.add(t));
    }
  }
  return { tokens: [...tokens], header };
}

type Rule = {
  kind: MaskedItem["kind"];
  placeholder: string;
  pattern: RegExp;
  keepPrefix?: boolean; // conserve le libellé (groupe 1), ex. « Nationalité : [MASQUÉ] »
};

const MONTHS =
  "janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre";

const RULES: Rule[] = [
  { kind: "email", placeholder: "[EMAIL]", pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  {
    kind: "lien",
    placeholder: "[LIEN]",
    pattern:
      /(?:https?:\/\/|www\.)\S+|(?:linkedin|github|facebook|instagram|tiktok|twitter|x)\.com\/\S*/gi,
  },
  {
    kind: "telephone",
    placeholder: "[TÉLÉPHONE]",
    pattern:
      /(?:(?:\+|00)33[\s.-]?(?:\(0\)[\s.-]?)?|(?<!\d)0)[1-9](?:[\s.-]?\d{2}){4}(?!\d)|\+\d{2,3}(?:[\s.-]?\d){8,12}/g,
  },
  {
    kind: "secu",
    placeholder: "[N° SÉCU]",
    pattern:
      /(?<!\d)[12][\s.]?\d{2}[\s.]?\d{2}[\s.]?(?:\d{2}|2[AB])[\s.]?\d{3}[\s.]?\d{3}(?:[\s.]?\d{2})?(?!\d)/g,
  },
  {
    kind: "naissance",
    placeholder: "[DATE-NAISSANCE]",
    pattern: new RegExp(
      `(?:n[ée]e?|n[ée]\\(e\\))\\s+le\\s+(?:\\d{1,2}(?:er)?[\\s/.-]+(?:\\d{1,2}|${MONTHS})[\\s/.-]+\\d{2,4})(?:\\s+à\\s+[\\p{Lu}][\\p{L}'’-]+(?:[ -][\\p{Lu}][\\p{L}'’-]+)*)?|date\\s+de\\s+naissance\\s*:?\\s*[^\\n]+`,
      "giu",
    ),
  },
  {
    kind: "age",
    placeholder: "[ÂGE]",
    pattern: /âg[ée]e?\s*(?:de)?\s*:?\s*\d{2}\s*ans|^\s*\d{2}\s*ans\s*$/gimu,
  },
  {
    kind: "adresse",
    placeholder: "[ADRESSE]",
    pattern:
      /\d{1,4}\s*(?:bis|ter)?,?\s+(?:rue|avenue|av\.|boulevard|bd|chemin|allée|allee|impasse|place|route|quai|cours|lotissement|résidence|residence|square)\b[^\n]*/giu,
  },
  {
    kind: "lieu",
    placeholder: "[LIEU]",
    pattern: /(?<!\d)\d{5}\s+[\p{Lu}][\p{L}'’-]+(?:[ -][\p{Lu}][\p{L}'’-]+)*/gu,
  },
  {
    kind: "nationalite",
    placeholder: "[MASQUÉ]",
    pattern: /(nationalit[ée]\s*:?\s*)[^\n]+/giu,
    keepPrefix: true,
  },
  {
    kind: "famille",
    placeholder: "[MASQUÉ]",
    pattern: /((?:situation\s+familiale|[ée]tat\s+civil)\s*:?\s*)[^\n]+/giu,
    keepPrefix: true,
  },
  {
    kind: "famille",
    placeholder: "[SITUATION-FAMILIALE]",
    pattern: new RegExp(
      // « marié » exige l'accent pour ne pas confondre avec le prénom « Marie ».
      `${before}(?:mariée|mariee|marié|c[ée]libataire|pacs[ée]e?|divorc[ée]e?|veuve|veuf)${after}(?:\\s*,?\\s*\\d+\\s+enfants?)?`,
      "giu",
    ),
  },
  {
    kind: "personne",
    placeholder: "[PERSONNE]",
    pattern:
      /(?:M\.|Mme|Mlle|Madame|Monsieur|Mr)\s+[\p{Lu}][\p{L}'’-]+(?:\s+[\p{Lu}][\p{L}'’-]+)?/gu,
  },
];

// Éléments que le recruteur peut signaler comme masqués à tort (ils sont alors envoyés en clair).
// Coordonnées et numéros restent toujours masqués : ils n'apportent rien à l'analyse.
export const RESTORABLE_KINDS: ReadonlySet<MaskedItem["kind"]> = new Set<MaskedItem["kind"]>([
  "nom",
  "personne",
  "lieu",
  "adresse",
  "naissance",
  "age",
  "nationalite",
  "famille",
  "manuel",
]);

// Clé de regroupement d'un élément masqué : casse, accents et espaces ignorés (« AESH » = « AESh »).
export function maskKey(original: string) {
  return normalize(original).replace(/\s+/g, " ").trim();
}

export type AnonymizeResult = {
  masked: string;
  items: MaskedItem[];
  identity: CandidateIdentity;
};

// `keep` : clés (maskKey) des éléments signalés comme masqués à tort, laissés en clair.
export function anonymize(
  text: string,
  fileName = "",
  metaAuthor = "",
  keep: ReadonlySet<string> = new Set(),
): AnonymizeResult {
  const kept = (kind: MaskedItem["kind"], original: string) =>
    RESTORABLE_KINDS.has(kind) && keep.has(maskKey(original));
  const items: MaskedItem[] = [];
  const identity: CandidateIdentity = {
    email: text.match(RULES[0]!.pattern)?.[0],
    phone: text.match(RULES[2]!.pattern)?.[0]?.trim(),
  };
  const { tokens, header } = detectNameTokens(text, fileName, metaAuthor);
  if (header || tokens.length) identity.name = header ?? tokens.join(" ");

  let masked = text;
  const applyRule = (rule: Rule) => {
    rule.pattern.lastIndex = 0;
    masked = masked.replace(rule.pattern, (match: string, prefix?: unknown) => {
      if (rule.keepPrefix && typeof prefix === "string") {
        const original = match.slice(prefix.length).trim();
        if (kept(rule.kind, original)) return match;
        items.push({ kind: rule.kind, original, placeholder: rule.placeholder });
        return `${prefix}${rule.placeholder}`;
      }
      if (kept(rule.kind, match.trim())) return match;
      items.push({ kind: rule.kind, original: match.trim(), placeholder: rule.placeholder });
      return rule.placeholder;
    });
  };

  // 1. Coordonnées (e-mail, liens, téléphones) en premier : elles contiennent souvent le nom.
  RULES.slice(0, 3).forEach(applyRule);

  // 2. Nom du candidat, les plus longs d'abord pour masquer « Marie-Claire » avant « Marie ».
  for (const token of [...tokens].sort((a, b) => b.length - a.length)) {
    masked = masked.replace(wordPattern(token), (match) => {
      if (kept("nom", match)) return match;
      items.push({ kind: "nom", original: match, placeholder: "[CANDIDAT]" });
      return "[CANDIDAT]";
    });
  }
  masked = masked.replace(/\[CANDIDAT\](?:[\s-]+\[CANDIDAT\])+/g, "[CANDIDAT]");

  // 3. Autres informations identifiantes ou sensibles.
  RULES.slice(3).forEach(applyRule);

  // Âge isolé dans l'en-tête (« — 32 ans »), sans toucher à « 3 ans d'expérience » plus bas.
  const lines = masked.split("\n");
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    lines[i] = lines[i]!.replace(
      /(?<![\p{L}\p{N}])(1[6-9]|[2-6]\d)\s*ans(?![\p{L}])(?!\s*(?:d['’]|de\s|en\s|dans|chez|au\s|à\s|comme|d’))/gu,
      (match) => {
        if (kept("age", match)) return match;
        items.push({ kind: "age", original: match, placeholder: "[ÂGE]" });
        return "[ÂGE]";
      },
    );
  }
  masked = lines.join("\n");

  return {
    masked: masked
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    items,
    identity,
  };
}

// Couche 4 : termes signalés par le recruteur lors de la relecture.
export function applyManualTerms(masked: string, terms: string[]) {
  const items: MaskedItem[] = [];
  let out = masked;
  for (const term of terms.map((t) => t.trim()).filter((t) => t.length >= 2)) {
    out = out.replace(wordPattern(term), (match) => {
      items.push({ kind: "manuel", original: match, placeholder: "[MASQUÉ]" });
      return "[MASQUÉ]";
    });
  }
  return { masked: out, items };
}

// Couche 4 : éléments signalés par le recruteur comme masqués à tort (« AESH » pris pour un nom…).
// L'anonymisation est refaite sans eux, puis tout ce qui était masqué auparavant le reste : les noms
// trouvés dans les métadonnées du PDF (non conservées) et les termes ajoutés à une relecture précédente.
// Les éléments rétablis restent dans la liste, marqués `restored`, pour pouvoir être de nouveau masqués.
export function restoreMasking(
  originalText: string,
  fileName: string,
  previous: MaskedItem[],
  keepTerms: string[],
) {
  const wanted = new Set(keepTerms.map(maskKey));
  const keep = new Set(
    previous
      .filter((i) => RESTORABLE_KINDS.has(i.kind) && wanted.has(maskKey(i.original)))
      .map((i) => maskKey(i.original)),
  );
  const rebuilt = anonymize(originalText, fileName, "", keep);
  let masked = rebuilt.masked;
  const items = [...rebuilt.items];
  for (const item of previous) {
    if (item.kind !== "nom" && item.kind !== "manuel") continue;
    if (item.original.length < 2 || keep.has(maskKey(item.original))) continue;
    masked = masked.replace(wordPattern(item.original), (match) => {
      items.push({ kind: item.kind, original: match, placeholder: item.placeholder });
      return item.placeholder;
    });
  }
  const listed = new Set<string>();
  for (const item of previous) {
    const key = maskKey(item.original);
    if (!keep.has(key) || listed.has(key)) continue;
    listed.add(key);
    items.push({
      kind: item.kind,
      original: item.original,
      placeholder: item.placeholder,
      restored: true,
    });
  }
  return { masked, items };
}

// Contrôle final : aucune donnée masquée ne doit subsister dans la version transmise
// (sauf les éléments rétablis en clair par le recruteur).
export function findLeaks(masked: string, items: MaskedItem[]) {
  const leaks = new Set<string>();
  for (const item of items) {
    if (item.restored) continue;
    if (
      ["nom", "email", "telephone", "secu", "manuel"].includes(item.kind) &&
      item.original.length >= 2
    ) {
      if (wordPattern(item.original).test(masked)) leaks.add(item.original);
    }
  }
  for (const rule of RULES.slice(0, 3)) {
    rule.pattern.lastIndex = 0;
    for (const m of masked.matchAll(rule.pattern)) leaks.add(m[0]);
  }
  return [...leaks];
}
