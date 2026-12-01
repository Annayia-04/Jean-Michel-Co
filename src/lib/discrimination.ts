// Filet de sécurité contre les critères discriminatoires (article L1132-1 du Code du travail),
// en plus des consignes données à l'IA : critères proposés par la consigne vocale, axes de
// notation. Les termes sont précis pour ne bloquer ni « enfants en bas âge », ni « 3 ans
// d'expérience », ni « éducateur de jeunes enfants ».

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const DISCRIMINATORY: [RegExp, string][] = [
  [
    /(?<!(bas|tout|tous|premier|jeune) )\bage(e|s|es)?\b|\bjeunes? (diplomee?s?|femmes?|hommes?|candidate?s?|profils?)\b/,
    "l'âge",
  ],
  [/\bsexe\b|\bmasculin\b|\bfeminin\b/, "le sexe"],
  [/\bnationalite|\borigine ethnique\b|\bpays d.origine\b/, "l'origine ou la nationalité"],
  [/\breligi|\bconfession\b/, "la religion"],
  [/\benceinte\b|\bgrossesse\b/, "la grossesse"],
  [
    /\bsituation (de famille|familiale|matrimoniale)\b|\bcelibataire\b|\bmariee?s?\b|\bsans enfants?\b/,
    "la situation de famille",
  ],
  [
    /\bdomicil|\blieu de residence\b|\bresid(ant|ante|ent|ente)s?\b|\bhabit(e|ent|ant|ante)s?\b/,
    "le lieu de résidence",
  ],
  [/\bapparence\b|\borientation sexuelle\b|\bsyndica|\betat de sante\b/, "un motif interdit"],
];

// « Moins de 30 ans » désigne l'âge, sauf s'il est question d'expérience, d'ancienneté ou d'inactivité.
const YEARS = /\b(moins|plus) de \d+ ans\b/;
const SENIORITY = /experience|anciennete|inactivite/;

// Motif discriminatoire repéré dans un texte (« l'âge », « le lieu de résidence »…), ou null.
export function discriminatoryMotive(text: string): string | null {
  const t = normalize(text);
  if (YEARS.test(t) && !SENIORITY.test(t)) return "l'âge";
  return DISCRIMINATORY.find(([pattern]) => pattern.test(t))?.[1] ?? null;
}
