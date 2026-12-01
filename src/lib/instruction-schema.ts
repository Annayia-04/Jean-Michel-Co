import { z } from "zod";
import {
  SHORTLIST_MAX,
  SHORTLIST_MIN,
  criterionFormSchema,
  criterionKindLabels,
} from "./campaign-schema";

// Consigne de tri dictée (ou tapée) par la recruteuse dans la page d'une campagne :
// l'IA propose des changements de réglages, appliqués seulement après validation.
// Schémas et textes partagés entre la fenêtre « Consigne vocale » et les fonctions serveur.

export const MAX_DICTATION_SECONDS = 120;
export const MAX_AUDIO_MB = 10;
export const INSTRUCTION_MAX_LENGTH = 4000;
export const MAX_CHANGES = 20;
export const MAX_CRITERIA = 20;

export const criterionStateSchema = criterionFormSchema.extend({ enabled: z.boolean() });
export type CriterionState = z.infer<typeof criterionStateSchema>;

export const proposeInstructionSchema = z.object({
  campaignId: z.string().min(1),
  text: z
    .string()
    .trim()
    .min(3, "La consigne est vide.")
    .max(INSTRUCTION_MAX_LENGTH, `${INSTRUCTION_MAX_LENGTH} caractères maximum.`),
});

const appliedChangeSchema = z.discriminatedUnion("action", [
  criterionStateSchema.extend({ action: z.literal("ajouter") }),
  criterionStateSchema.extend({ action: z.literal("modifier"), id: z.string().uuid() }),
  z.object({ action: z.literal("supprimer"), id: z.string().uuid() }),
]);
export type AppliedChange = z.infer<typeof appliedChangeSchema>;

const weight = z.number().int().min(0).max(100);

export const applyInstructionSchema = z
  .object({
    campaignId: z.string().min(1),
    changes: z.array(appliedChangeSchema).max(MAX_CHANGES, `${MAX_CHANGES} changements maximum.`),
    // Nouvelle pondération de chacun des axes existants de la campagne.
    weights: z
      .array(z.object({ id: z.string().min(1), weight }))
      .refine(
        (list) => list.reduce((sum, w) => sum + w.weight, 0) === 100,
        "La somme des pondérations doit faire 100 %.",
      )
      .nullable(),
    shortlistSize: z.number().int().min(SHORTLIST_MIN).max(SHORTLIST_MAX).nullable(),
  })
  .refine((d) => {
    const ids = d.changes.flatMap((c) => (c.action === "ajouter" ? [] : [c.id]));
    return new Set(ids).size === ids.length;
  }, "Un même critère ne peut changer qu'une fois.")
  .refine(
    (d) => d.changes.length > 0 || d.weights !== null || d.shortlistSize !== null,
    "Aucun changement à appliquer.",
  );
export type ApplyInstructionInput = z.infer<typeof applyInstructionSchema>;

// Pondération d'un axe de score (libellé pour l'aperçu).
export type AxisWeight = { id: string; label: string; weight: number };

export type ProposedChange =
  | { key: string; action: "ajouter"; after: CriterionState; reason: string }
  | {
      key: string;
      action: "modifier";
      id: string;
      before: CriterionState;
      after: CriterionState;
      reason: string;
    }
  | { key: string; action: "supprimer"; id: string; before: CriterionState; reason: string };

export type InstructionProposal = {
  summary: string;
  changes: ProposedChange[];
  weights: { before: AxisWeight[]; after: AxisWeight[] } | null;
  shortlistSize: { before: number; after: number } | null;
  ignored: { instruction: string; reason: string }[];
};

// CV à réanalyser après un changement de critères (code CAND-xxx pour l'affichage).
export type ReanalysisTarget = { id: string; code: string };

// --- Phrases de l'aperçu, en toutes lettres ---

function quoted(value: string) {
  return value ? `« ${value} »` : "vide";
}

function describeState(s: CriterionState) {
  return [
    criterionKindLabels[s.kind],
    s.value ? `valeur ${quoted(s.value)}` : "sans valeur",
    s.eliminatory ? "éliminatoire" : "non éliminatoire",
    ...(s.enabled ? [] : ["désactivé"]),
  ].join(" · ");
}

export function describeChange(change: ProposedChange): { title: string; details: string[] } {
  if (change.action === "ajouter") {
    return {
      title: `Ajouter ${quoted(change.after.label)}`,
      details: [describeState(change.after)],
    };
  }
  if (change.action === "supprimer") {
    return {
      title: `Supprimer ${quoted(change.before.label)}`,
      details: [describeState(change.before)],
    };
  }
  const { before, after } = change;
  const onlyEnabled =
    before.enabled !== after.enabled &&
    before.kind === after.kind &&
    before.label === after.label &&
    before.value === after.value &&
    before.eliminatory === after.eliminatory;
  if (onlyEnabled) {
    return {
      title: `${after.enabled ? "Réactiver" : "Désactiver"} ${quoted(before.label)}`,
      details: [
        after.enabled
          ? "Il comptera de nouveau dans le pré-tri."
          : "Il est conservé, mais ne compte plus dans le pré-tri.",
      ],
    };
  }
  const details: string[] = [];
  if (before.label !== after.label)
    details.push(`Nom : ${quoted(before.label)} devient ${quoted(after.label)}`);
  if (before.kind !== after.kind)
    details.push(
      `Type : ${criterionKindLabels[before.kind]} devient ${criterionKindLabels[after.kind]}`,
    );
  if (before.value !== after.value)
    details.push(`Valeur : passe de ${quoted(before.value)} à ${quoted(after.value)}`);
  if (before.eliminatory !== after.eliminatory)
    details.push(after.eliminatory ? "Devient éliminatoire" : "N'est plus éliminatoire");
  if (before.enabled !== after.enabled) details.push(after.enabled ? "Réactivé" : "Désactivé");
  return { title: `Modifier ${quoted(before.label)}`, details };
}

export function describeWeights(before: AxisWeight[], after: AxisWeight[]) {
  const previous = new Map(before.map((a) => [a.id, a.weight]));
  return after
    .map((a) => {
      const old = previous.get(a.id);
      return old === undefined || old === a.weight
        ? `${a.label} ${a.weight} % (inchangé)`
        : `${a.label} ${a.weight} % (au lieu de ${old} %)`;
    })
    .join(", ");
}
