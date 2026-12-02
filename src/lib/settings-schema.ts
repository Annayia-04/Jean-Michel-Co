import { z } from "zod";
import { criterionKinds } from "./campaign-schema";
import { scoreAxesSchema, type ScoreAxis } from "./scoring";

// Paramètres de l'organisation (page « Paramètres », réservée à l'administrateur).

export const DEFAULT_ORG_NAME = "Signarama Montpellier";
export const DEFAULT_AI_CONTEXT =
  "Agence de signalétique d'entreprise à Vendargues (enseignes lumineuses, signalétique intérieure et extérieure, vitrophanie, marquage de véhicules), membre d'un réseau mondial. Structure de taille humaine. Recrutements les plus fréquents : assistant(e) commercial(e) et administratif(ve) (accueil, devis, facturation, commandes fournisseurs, planning de pose) et technicien(ne) poseur d'enseignes.";
export const DEFAULT_MODEL = "gpt-6-luna";

// Fournisseur de l'IA qui rédige : OpenAI (clé API, en ligne) ou un modèle Mistral servi par
// Ollama sur cet ordinateur. La transcription de la consigne vocale passe toujours par OpenAI.
export const aiProviders = ["openai", "ollama"] as const;
export type AiProvider = (typeof aiProviders)[number];
// 127.0.0.1 plutôt que localhost : sous Windows, localhost peut viser ::1, où Ollama n'écoute pas.
export const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
// Le plus petit Mistral de la bibliothèque Ollama (3,0 Go, Q4) : c'est celui qui tient sur un
// poste de bureautique sans carte graphique. « mistral » (7B) reste possible, plus précis mais
// deux fois plus lourd et sensiblement plus lent sur un processeur.
// Modèle local par défaut.
// Mesuré sur le poste de développement (GTX 1050 Ti, 4 Go) : qwen2.5:3b tourne entièrement sur la
// carte à ~24 jetons/s ; mistral:7b (4,4 Go) déborde de la mémoire vidéo et retombe à 7 jetons/s
// sur le processeur ; ministral-3:3b fait tomber le moteur (exit 0xe06d7363).
// Écart assumé à la ligne « Mistral local » : c'est le seul 3B qui tourne ici. À arbitrer côté PO. « ministral-3:3b » a été écarté après essai : il fait tomber le moteur
// (llama-server, exit 0xe06d7363) sur le poste de développement. « mistral:7b » tourne, lentement :
// mesuré à 2,4 jetons/s sur ce poste, donc utilisable hors ligne mais pas pour une démonstration.
export const DEFAULT_OLLAMA_MODEL = "qwen2.5:3b";

// Ollama doit tourner sur cet ordinateur : on refuse toute autre adresse, pour que « local »
// reste vrai et que le serveur ne puisse pas être utilisé pour joindre une autre machine.
export function isLocalUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "[::1]" ||
      host.endsWith(".localhost")
    );
  } catch {
    return false;
  }
}
export const DEFAULT_IMPORTED_LABEL = "Importé dans Hackathon Oreegami";
export const DEFAULT_RETENTION_MONTHS = 24;

export const defaultCriterionSchema = z.object({
  kind: z.enum(criterionKinds),
  label: z.string().trim().min(2, "Donnez un nom au critère.").max(120),
  value: z.string().trim().max(200),
  eliminatory: z.boolean(),
  enabled: z.boolean(),
});
export type DefaultCriterion = z.infer<typeof defaultCriterionSchema>;

// Critères par défaut : ceux de l'annonce Assistant(e) commercial(e) et administratif(ve).
export const DEFAULT_CRITERIA: DefaultCriterion[] = [
  {
    kind: "diplome",
    label: "Diplôme",
    value: "Bac+2 minimum (BTS Gestion de la PME, NDRC, SAM ou équivalent)",
    eliminatory: true,
    enabled: true,
  },
  {
    kind: "libre",
    label: "Expérience appréciée",
    value:
      "Administration des ventes, agence de communication, imprimerie ou enseigniste (un plus, non exigé)",
    eliminatory: false,
    enabled: true,
  },
  {
    kind: "libre",
    label: "Outils",
    value: "Pack Office",
    eliminatory: false,
    enabled: true,
  },
  {
    kind: "inactivite_max",
    label: "Période d'inactivité maximale",
    value: "12 mois",
    eliminatory: false,
    enabled: false,
  },
];

export const organisationSchema = z.object({
  name: z.string().trim().min(2, "Indiquez le nom de l'organisation.").max(80),
  aiContext: z.string().trim().max(1000, "1 000 caractères maximum."),
});

export const iaSchema = z.object({
  provider: z.enum(aiProviders),
  // IA de l'assistant Jean Michel, réglée à part : OpenAI par défaut, même si le Sas est en local.
  assistantProvider: z.enum(aiProviders),
  model: z.string().trim().min(2, "Indiquez le modèle.").max(80),
  ollamaUrl: z
    .string()
    .trim()
    .max(200)
    .refine(isLocalUrl, "Adresse locale attendue, par exemple http://127.0.0.1:11434."),
  ollamaModel: z
    .string()
    .trim()
    .min(2, "Indiquez le modèle local.")
    .max(80)
    .regex(/^[\w.:/-]+$/, "Nom de modèle Ollama invalide."),
  // Absent : on garde la clé enregistrée. Une chaîne : nouvelle clé.
  apiKey: z.string().trim().max(400).optional(),
  clearApiKey: z.boolean().optional(),
});

export const criteresSchema = z.object({
  items: z.array(defaultCriterionSchema).max(20),
  equivalences: z.string().trim().max(500, "500 caractères maximum."),
});

// Axes de notation recopiés dans chaque nouvelle campagne.
export const notationSchema = z.object({ axes: scoreAxesSchema });

export const gmailFrequencies = ["manuel", "15", "60"] as const;
export type GmailFrequency = (typeof gmailFrequencies)[number];
export const gmailFrequencyLabels: Record<GmailFrequency, string> = {
  manuel: "Uniquement avec le bouton « Importer depuis Gmail »",
  "15": "Toutes les 15 minutes",
  "60": "Toutes les heures",
};

export const gmailSchema = z.object({
  address: z.union([
    z.literal(""),
    z.string().trim().toLowerCase().email("Adresse e-mail invalide."),
  ]),
  appPassword: z.string().max(100).optional(),
  clearAppPassword: z.boolean().optional(),
  frequency: z.enum(gmailFrequencies),
  importedLabel: z.string().trim().max(100),
});

export const securiteSchema = z.object({
  retentionMonths: z.number().int().min(1, "1 mois minimum.").max(60, "60 mois maximum."),
  require2fa: z.boolean(),
});

export type TestResult = { at: string; ok: boolean; message: string };
export type SecretInfo = {
  set: boolean;
  hint: string | null;
  source: "parametres" | "environnement" | null;
};
export type GmailSyncSummary = {
  at: string;
  ok: boolean;
  imported: number;
  skipped: number;
  errors: number;
  message: string;
};

// Vue envoyée au navigateur : les secrets n'y figurent jamais, seulement leur présence.
export type PublicSettings = {
  organisation: { name: string; aiContext: string };
  ia: {
    provider: AiProvider;
    assistantProvider: AiProvider;
    model: string;
    apiKey: SecretInfo;
    ollamaUrl: string;
    ollamaModel: string;
    lastTest: TestResult | null;
  };
  criteres: { items: DefaultCriterion[]; equivalences: string; reviewed: boolean };
  notation: { axes: ScoreAxis[] };
  gmail: {
    address: string;
    appPassword: SecretInfo;
    frequency: GmailFrequency;
    importedLabel: string;
    lastTest: TestResult | null;
    labels: string[];
    lastSync: GmailSyncSummary | null;
  };
  securite: { retentionMonths: number; require2fa: boolean };
};

export type SetupItem = {
  id: string;
  label: string;
  done: boolean;
  detail: string;
  section: "organisation" | "ia" | "criteres" | "gmail" | "securite" | "utilisateurs" | "campagnes";
};
