import { z } from "zod";

// Axes de score d'une campagne : l'IA note chaque axe sur 100, et le score du CV est la somme
// des points de chaque axe, rapportés à sa pondération (le total des pondérations fait 100).

export type ScoreAxis = { id: string; label: string; description: string; weight: number };

// Axes d'origine du module RH. Leurs identifiants sont ceux des notes des analyses existantes.
export const DEFAULT_SCORE_AXES: ScoreAxis[] = [
  {
    id: "experience",
    label: "Expérience",
    description:
      "Durée et pertinence de l'expérience au regard du poste : devis, facturation, relances, commandes, accueil, idéalement en ADV, agence de communication, imprimerie ou chez un enseigniste.",
    weight: 40,
  },
  {
    id: "equipe",
    label: "Relation client et organisation",
    description:
      "Éléments concrets d'accueil et de suivi client, de coordination (planning, production, fournisseurs) et de polyvalence.",
    weight: 35,
  },
  {
    id: "diplomes",
    label: "Diplômes et outils",
    description:
      "Adéquation des diplômes aux exigences du poste (Bac+2 type BTS GPME, NDRC, SAM) et maîtrise des outils (Pack Office, logiciel de devis, CRM).",
    weight: 25,
  },
];

export const MAX_AXES = 8;

const normalizeLabel = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export const scoreAxisSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{2,40}$/, "Identifiant d'axe invalide."),
  label: z.string().trim().min(2, "Donnez un nom à l'axe.").max(60, "60 caractères maximum."),
  description: z.string().trim().max(300, "300 caractères maximum."),
  weight: z.number().int().min(0).max(100),
});

export const scoreAxesSchema = z
  .array(scoreAxisSchema)
  .min(1, "Gardez au moins un axe.")
  .max(MAX_AXES, `${MAX_AXES} axes au maximum.`)
  .refine(
    (axes) => axes.reduce((sum, a) => sum + a.weight, 0) === 100,
    "La somme des pondérations doit faire 100 %.",
  )
  .refine((axes) => new Set(axes.map((a) => a.id)).size === axes.length, "Axe en double.")
  .refine(
    (axes) => new Set(axes.map((a) => normalizeLabel(a.label))).size === axes.length,
    "Deux axes portent le même nom.",
  );

export function newAxisId() {
  return `ax_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

// Axes d'une campagne (les axes d'origine si la liste est vide).
export function campaignAxes(campaign: { scoreAxes: ScoreAxis[] }) {
  return campaign.scoreAxes.length > 0 ? campaign.scoreAxes : DEFAULT_SCORE_AXES;
}

// Points d'un axe, rapportés à sa pondération (ex. 32/40).
export function axisPoints(score: number, weight: number) {
  return Math.round((score * weight) / 100);
}

export type AxisRow = { axis: ScoreAxis; score: number | null; points: number };

// Détail du score d'un CV avec les axes actuels. Un axe ajouté après l'analyse n'a pas de note :
// il vaut 0 point jusqu'à la réanalyse du CV.
export function scoreBreakdown(scores: Record<string, number> | undefined, axes: ScoreAxis[]) {
  const rows: AxisRow[] = axes.map((axis) => {
    const value = scores?.[axis.id];
    const score = typeof value === "number" ? value : null;
    return { axis, score, points: score === null ? 0 : axisPoints(score, axis.weight) };
  });
  return {
    rows,
    total: rows.reduce((sum, r) => sum + r.points, 0),
    missing: rows.filter((r) => r.score === null).map((r) => r.axis),
  };
}

// Résumé pour l'historique (« Expérience 40 %, Travail en équipe 35 %… »).
export function summarizeAxes(axes: ScoreAxis[]) {
  return axes.map((a) => `${a.label} ${a.weight} %`).join(", ");
}
