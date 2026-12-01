import { z } from "zod";

// Schémas partagés entre les formulaires (navigateur) et les fonctions serveur.

export const campaignStatuses = ["Ouverte", "Entretiens", "Clôturée"] as const;
export const criterionKinds = ["experience_min", "inactivite_max", "diplome", "libre"] as const;

export const criterionKindLabels: Record<(typeof criterionKinds)[number], string> = {
  experience_min: "Expérience minimale",
  inactivite_max: "Période d'inactivité maximale",
  diplome: "Diplôme",
  libre: "Autre critère",
};

// Nombre de meilleurs profils à faire ressortir dans chaque campagne.
export const SHORTLIST_MIN = 1;
export const SHORTLIST_MAX = 10;
export const shortlistSizes = Array.from(
  { length: SHORTLIST_MAX - SHORTLIST_MIN + 1 },
  (_, i) => SHORTLIST_MIN + i,
);
export const profilesLabel = (n: number) => `${n} profil${n > 1 ? "s" : ""}`;

const shortlistSize = z.coerce.number().int().min(SHORTLIST_MIN).max(SHORTLIST_MAX);

export const campaignFormSchema = z.object({
  title: z.string().trim().min(2, "Indiquez l'intitulé du poste.").max(120),
  team: z.string().trim().max(120),
  location: z.string().trim().max(120),
  gmailLabel: z.string().trim().max(200),
  status: z.enum(campaignStatuses),
  shortlistSize,
});
export type CampaignFormValues = z.infer<typeof campaignFormSchema>;
// Valeurs saisies avant conversion (zod 4 : le nombre de profils arrive en texte du champ).
export type CampaignFormInput = z.input<typeof campaignFormSchema>;

export const campaignUpdateSchema = campaignFormSchema.extend({ id: z.string().min(1) });

export const campaignIdSchema = z.object({ id: z.string().min(1) });

export const shortlistSchema = z.object({ id: z.string().min(1), size: shortlistSize });

export const criterionFormSchema = z.object({
  kind: z.enum(criterionKinds),
  label: z.string().trim().min(2, "Donnez un nom au critère.").max(120),
  value: z.string().trim().max(200),
  eliminatory: z.boolean(),
});
export type CriterionFormValues = z.infer<typeof criterionFormSchema>;

export const criterionSaveSchema = criterionFormSchema.extend({
  campaignId: z.string().min(1),
  id: z.string().uuid().optional(),
});

export const criterionToggleSchema = z.object({ id: z.string().uuid(), enabled: z.boolean() });

export const criterionIdSchema = z.object({ id: z.string().uuid() });
