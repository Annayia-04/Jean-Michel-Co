import { z } from "zod";
import type { ScoreAxis } from "./scoring";

// Élément masqué lors de l'anonymisation (l'original n'est jamais envoyé à l'IA), sauf s'il a été
// signalé à la relecture comme masqué à tort (`restored`) : il est alors transmis en clair.
export type MaskedItem = {
  kind:
    | "nom"
    | "email"
    | "telephone"
    | "lien"
    | "adresse"
    | "lieu"
    | "naissance"
    | "age"
    | "secu"
    | "nationalite"
    | "famille"
    | "personne"
    | "manuel";
  original: string;
  placeholder: string;
  restored?: boolean;
};

// Origine d'un CV telle qu'affichée (« Dépôt PDF » reste la valeur enregistrée pour un import manuel).
export function sourceLabel(source: string) {
  return source === "Dépôt PDF" ? "Import de fichier" : source;
}

export const maskedKindLabels: Record<MaskedItem["kind"], string> = {
  nom: "Nom du candidat",
  email: "E-mail",
  telephone: "Téléphone",
  lien: "Lien",
  adresse: "Adresse",
  lieu: "Code postal et ville",
  naissance: "Date de naissance",
  age: "Âge",
  secu: "N° de sécurité sociale",
  nationalite: "Nationalité",
  famille: "Situation familiale",
  personne: "Personne citée",
  manuel: "Masqué à la relecture",
};

// Coordonnées retrouvées dans le CV, affichées seulement à la demande du recruteur.
export type CandidateIdentity = {
  name?: string | undefined;
  email?: string | undefined;
  phone?: string | undefined;
};

export type Flag = { kind: "positif" | "attention"; label: string };

// Réponse attendue de l'IA. Le même format est imposé au modèle (JSON Schema strict ci-dessous).
// `scores` : une note sur 100 par axe de la campagne, par identifiant d'axe (« experience »…).
export const analysisSchema = z.object({
  yearsExperience: z.number(),
  longestGapMonths: z.number().int(),
  mainDegree: z.string(),
  scores: z.record(z.string(), z.number().int().min(0).max(100)),
  criteria: z.array(
    z.object({
      criterionId: z.string(),
      met: z.enum(["oui", "non", "incertain"]),
      justification: z.string(),
    }),
  ),
  flags: z.array(z.object({ kind: z.enum(["positif", "attention"]), label: z.string() })),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
  summary: z.string(),
  questions: z.array(z.object({ theme: z.string(), question: z.string(), relance: z.string() })),
  situations: z.array(z.object({ title: z.string(), scenario: z.string(), observe: z.string() })),
});
export type CandidateAnalysis = z.infer<typeof analysisSchema>;

const str = { type: "string" } as const;
// Objet JSON Schema au format « strict » d'OpenAI : tous les champs requis, aucun champ en plus.
export const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

// Construit pour chaque campagne : une propriété de `scores` par axe de notation.
export const analysisJsonSchemaFor = (axes: ScoreAxis[]) =>
  obj({
    yearsExperience: {
      type: "number",
      description: "Années d'expérience professionnelle pertinentes (décimales possibles).",
    },
    longestGapMonths: {
      type: "integer",
      description:
        "Plus longue période sans activité professionnelle ni formation, en mois (0 si aucune).",
    },
    mainDegree: {
      ...str,
      description:
        "Diplôme le plus pertinent pour le poste, tel qu'écrit dans le CV, ou « Non renseigné ».",
    },
    scores: obj(
      Object.fromEntries(
        axes.map((a) => [a.id, { type: "integer", description: `${a.label} : de 0 à 100` }]),
      ),
    ),
    criteria: {
      type: "array",
      items: obj({
        criterionId: str,
        met: { type: "string", enum: ["oui", "non", "incertain"] },
        justification: str,
      }),
    },
    flags: {
      type: "array",
      items: obj({ kind: { type: "string", enum: ["positif", "attention"] }, label: str }),
    },
    strengths: { type: "array", items: str },
    concerns: { type: "array", items: str },
    summary: str,
    questions: { type: "array", items: obj({ theme: str, question: str, relance: str }) },
    situations: { type: "array", items: obj({ title: str, scenario: str, observe: str }) },
  });

export const candidateStatusLabels = {
  a_relire: "À relire",
  en_analyse: "Analyse en cours",
  analyse: "Analysé",
  erreur: "Erreur d'analyse",
  illisible: "Texte illisible",
} as const;

export const MAX_FILE_MB = 15;

// Formats de CV acceptés (import manuel et pièces jointes Gmail).
export const CV_FORMATS_LABEL = "PDF, Word (.docx, .doc) ou LibreOffice (.odt)";
const CV_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  odt: "application/vnd.oasis.opendocument.text",
};
export const CV_ACCEPT = [
  ...Object.keys(CV_TYPES).map((e) => `.${e}`),
  ...Object.values(CV_TYPES),
].join(",");

const extensionOf = (fileName: string) =>
  /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? "";

export function isCvFile(fileName: string, mimeType = "") {
  return extensionOf(fileName) in CV_TYPES || Object.values(CV_TYPES).includes(mimeType);
}

// Type MIME du fichier d'origine, d'après son extension.
export function cvContentType(fileName: string) {
  return CV_TYPES[extensionOf(fileName)] ?? "application/octet-stream";
}
export const MAX_FILES_PER_UPLOAD = 40;
// Durée de séjour dans la corbeille avant suppression définitive automatique.
export const TRASH_DAYS = 30;

export function candidateCode(seq: number) {
  return `CAND-${String(seq).padStart(3, "0")}`;
}

// Part des critères actifs remplis (« incertain » compte pour moitié).
export function criteriaRate(analysis: CandidateAnalysis) {
  if (analysis.criteria.length === 0) return 100;
  const points = analysis.criteria.reduce(
    (sum, c) => sum + (c.met === "oui" ? 1 : c.met === "incertain" ? 0.5 : 0),
    0,
  );
  return Math.round((points / analysis.criteria.length) * 100);
}
