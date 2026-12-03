import {
  DEFAULT_AI_CONTEXT,
  DEFAULT_CRITERIA,
  DEFAULT_IMPORTED_LABEL,
  DEFAULT_MODEL,
  DEFAULT_OLLAMA_MODEL,
  DEFAULT_OLLAMA_URL,
  DEFAULT_ORG_NAME,
  DEFAULT_RETENTION_MONTHS,
  aiProviders,
  defaultCriterionSchema,
  isLocalUrl,
  type AiProvider,
  gmailFrequencies,
  type DefaultCriterion,
  type GmailFrequency,
  type GmailSyncSummary,
  type PublicSettings,
  type SecretInfo,
  type TestResult,
} from "../lib/settings-schema";
import { DEFAULT_SCORE_AXES, scoreAxesSchema, type ScoreAxis } from "../lib/scoring";
import { decryptSecret, encryptSecret } from "./crypto";
import { getDb } from "./db/client";
import { settings } from "./db/schema";

export type Section = "organisation" | "ia" | "criteres" | "notation" | "gmail" | "securite";
type StoredSecret = { enc: string; hint: string | null };

export type StoredSettings = {
  organisation: { name: string; aiContext: string };
  ia: {
    provider: AiProvider;
    assistantProvider: AiProvider;
    model: string;
    apiKey: StoredSecret | null;
    ollamaUrl: string;
    ollamaModel: string;
    lastTest: TestResult | null;
  };
  criteres: { items: DefaultCriterion[]; equivalences: string; reviewed: boolean };
  notation: { axes: ScoreAxis[] };
  gmail: {
    address: string;
    appPassword: StoredSecret | null;
    frequency: GmailFrequency;
    importedLabel: string;
    lastTest: TestResult | null;
    labels: string[];
    lastSync: GmailSyncSummary | null;
  };
  securite: { retentionMonths: number; require2fa: boolean };
};

type Raw = Record<string, unknown> | undefined;

function str(v: unknown, fallback: string) {
  return typeof v === "string" ? v : fallback;
}
function bool(v: unknown, fallback: boolean) {
  return typeof v === "boolean" ? v : fallback;
}
function secret(v: unknown): StoredSecret | null {
  if (v && typeof v === "object" && typeof (v as StoredSecret).enc === "string") {
    const s = v as StoredSecret;
    return { enc: s.enc, hint: typeof s.hint === "string" ? s.hint : null };
  }
  return null;
}
function obj<T>(v: unknown): T | null {
  return v && typeof v === "object" ? (v as T) : null;
}

function parse(map: Record<string, Raw>): StoredSettings {
  const o = map["organisation"] ?? {};
  const ia = map["ia"] ?? {};
  const cr = map["criteres"] ?? {};
  const no = map["notation"] ?? {};
  const axes = scoreAxesSchema.safeParse(no["axes"]);
  const gm = map["gmail"] ?? {};
  const se = map["securite"] ?? {};
  const items = Array.isArray(cr["items"])
    ? cr["items"].flatMap((i) => {
        const r = defaultCriterionSchema.safeParse(i);
        return r.success ? [r.data] : [];
      })
    : DEFAULT_CRITERIA;
  const frequency = gmailFrequencies.includes(gm["frequency"] as GmailFrequency)
    ? (gm["frequency"] as GmailFrequency)
    : "manuel";
  const months = typeof se["retentionMonths"] === "number" ? se["retentionMonths"] : NaN;
  return {
    organisation: {
      name: str(o["name"], DEFAULT_ORG_NAME),
      aiContext: str(o["aiContext"], DEFAULT_AI_CONTEXT),
    },
    ia: {
      // Sans réglage enregistré : le modèle local, rien ne sort du poste (décision A2, lot L3 de
      // l'audit). Envoyer à un service externe reste un choix explicite dans les Paramètres.
      provider: aiProviders.includes(ia["provider"] as AiProvider)
        ? (ia["provider"] as AiProvider)
        : "ollama",
      assistantProvider: aiProviders.includes(ia["assistantProvider"] as AiProvider)
        ? (ia["assistantProvider"] as AiProvider)
        : "ollama",
      model: str(ia["model"], process.env["OPENAI_MODEL"] || DEFAULT_MODEL),
      apiKey: secret(ia["apiKey"]),
      ollamaUrl:
        typeof ia["ollamaUrl"] === "string" && isLocalUrl(ia["ollamaUrl"])
          ? ia["ollamaUrl"]
          : DEFAULT_OLLAMA_URL,
      ollamaModel: str(ia["ollamaModel"], DEFAULT_OLLAMA_MODEL),
      lastTest: obj<TestResult>(ia["lastTest"]),
    },
    notation: { axes: axes.success ? axes.data : DEFAULT_SCORE_AXES },
    criteres: {
      items,
      equivalences: str(cr["equivalences"], ""),
      reviewed: bool(cr["reviewed"], false),
    },
    gmail: {
      address: str(gm["address"], ""),
      appPassword: secret(gm["appPassword"]),
      frequency,
      importedLabel: str(gm["importedLabel"], DEFAULT_IMPORTED_LABEL),
      lastTest: obj<TestResult>(gm["lastTest"]),
      labels: Array.isArray(gm["labels"])
        ? gm["labels"].filter((l): l is string => typeof l === "string")
        : [],
      lastSync: obj<GmailSyncSummary>(gm["lastSync"]),
    },
    securite: {
      retentionMonths:
        Number.isInteger(months) && months >= 1 && months <= 60 ? months : DEFAULT_RETENTION_MONTHS,
      // Facultative par défaut pendant le hackathon (l'administrateur peut la rendre obligatoire
      // dans Paramètres › Sécurité ; à remettre obligatoire avant un vrai déploiement).
      require2fa: bool(se["require2fa"], false),
    },
  };
}

const globalForSettings = globalThis as unknown as {
  __oreegamiSettings?: Promise<StoredSettings> | undefined;
};

async function load() {
  const db = await getDb();
  const rows = await db.select().from(settings);
  return parse(Object.fromEntries(rows.map((r) => [r.key, r.value])));
}

// Paramètres complets (secrets chiffrés), mis en cache jusqu'au prochain enregistrement.
export function getStoredSettings(): Promise<StoredSettings> {
  globalForSettings.__oreegamiSettings ??= load().catch((error) => {
    globalForSettings.__oreegamiSettings = undefined;
    throw error;
  });
  return globalForSettings.__oreegamiSettings;
}

export async function writeSection<S extends Section>(
  section: S,
  value: StoredSettings[S],
  actorId: string | null,
) {
  const db = await getDb();
  const now = new Date();
  const json = value as unknown as Record<string, unknown>;
  await db
    .insert(settings)
    .values({ key: section, value: json, updatedAt: now, updatedBy: actorId })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: json, updatedAt: now, updatedBy: actorId },
    });
  globalForSettings.__oreegamiSettings = undefined;
}

// Met à jour une partie d'une section (résultats de test, dernier import…) sans toucher au reste.
export async function patchSection<S extends Section>(
  section: S,
  patch: Partial<StoredSettings[S]>,
  actorId: string | null = null,
) {
  const current = await getStoredSettings();
  await writeSection(section, { ...current[section], ...patch }, actorId);
}

export function sealSecret(plain: string, withHint: boolean): StoredSecret {
  const clean = plain.trim();
  return { enc: encryptSecret(clean), hint: withHint ? clean.slice(-4) : null };
}

function openSecret(s: StoredSecret | null): string | null {
  if (!s) return null;
  try {
    return decryptSecret(s.enc);
  } catch (error) {
    console.error("Paramètres : secret illisible (BETTER_AUTH_SECRET a-t-il changé ?)", error);
    return null;
  }
}

function secretInfo(s: StoredSecret | null, envFallback?: string): SecretInfo {
  if (s) return { set: true, hint: s.hint, source: "parametres" };
  if (envFallback) return { set: true, hint: envFallback.slice(-4), source: "environnement" };
  return { set: false, hint: null, source: null };
}

export async function getPublicSettings(): Promise<PublicSettings> {
  const s = await getStoredSettings();
  return {
    organisation: s.organisation,
    ia: {
      provider: s.ia.provider,
      assistantProvider: s.ia.assistantProvider,
      model: s.ia.model,
      apiKey: secretInfo(s.ia.apiKey, process.env["OPENAI_API_KEY"]),
      ollamaUrl: s.ia.ollamaUrl,
      ollamaModel: s.ia.ollamaModel,
      lastTest: s.ia.lastTest,
    },
    criteres: s.criteres,
    notation: s.notation,
    gmail: {
      address: s.gmail.address,
      appPassword: secretInfo(s.gmail.appPassword),
      frequency: s.gmail.frequency,
      importedLabel: s.gmail.importedLabel,
      lastTest: s.gmail.lastTest,
      labels: s.gmail.labels,
      lastSync: s.gmail.lastSync,
    },
    securite: s.securite,
  };
}

// Clé et modèle pour l'analyse : Paramètres d'abord, sinon variables d'environnement.
export async function getOpenAiConfig() {
  const s = await getStoredSettings();
  return {
    apiKey: openSecret(s.ia.apiKey) ?? process.env["OPENAI_API_KEY"] ?? null,
    model: s.ia.model,
  };
}

// IA qui rédige (Sas, analyse des CV, consigne) : fournisseur choisi dans les Paramètres.
export async function getAiConfig() {
  const s = await getStoredSettings();
  return {
    provider: s.ia.provider,
    assistantProvider: s.ia.assistantProvider,
    // Modèle réellement utilisé, pour les messages d'erreur.
    model: s.ia.provider === "ollama" ? s.ia.ollamaModel : s.ia.model,
    openai: {
      apiKey: openSecret(s.ia.apiKey) ?? process.env["OPENAI_API_KEY"] ?? null,
      model: s.ia.model,
    },
    ollama: { url: s.ia.ollamaUrl, model: s.ia.ollamaModel },
  };
}

export async function getGmailCredentials() {
  const s = await getStoredSettings();
  const password = openSecret(s.gmail.appPassword);
  if (!s.gmail.address || !password) return null;
  return {
    address: s.gmail.address,
    password: password.replace(/\s+/g, ""),
    importedLabel: s.gmail.importedLabel.trim(),
    frequency: s.gmail.frequency,
  };
}
