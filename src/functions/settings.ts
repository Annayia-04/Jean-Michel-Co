import { createServerFn } from "@tanstack/react-start";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import OpenAI from "openai";
import {
  criteresSchema,
  gmailSchema,
  notationSchema,
  iaSchema,
  organisationSchema,
  securiteSchema,
  type SetupItem,
} from "@/lib/settings-schema";
import { getDb } from "@/server/db/client";
import { campaigns, user } from "@/server/db/schema";
import { logEvent } from "@/server/events";
import { ollamaNetworkMessage, ollamaStatusMessage } from "@/server/llm";
import {
  getAiConfig,
  getPublicSettings,
  getStoredSettings,
  patchSection,
  sealSecret,
  writeSection,
  type Section,
} from "@/server/settings";
import { refusedAxis } from "@/server/axes";
import { requireAdmin } from "./auth";

const sectionLabels: Record<Section, string> = {
  organisation: "organisation",
  ia: "intelligence artificielle",
  criteres: "critères par défaut",
  notation: "axes de notation par défaut",
  gmail: "boîte Gmail",
  securite: "conservation et sécurité",
};

async function logSettings(section: Section, actorId: string) {
  await logEvent(await getDb(), {
    type: "parametres_modifies",
    actorId,
    details: { section: sectionLabels[section] },
  });
}

async function computeSetup(): Promise<SetupItem[]> {
  const [s, pub, db] = await Promise.all([getStoredSettings(), getPublicSettings(), getDb()]);
  const [recruiters] = await db.select({ n: count() }).from(user).where(eq(user.role, "recruteur"));
  const [without2fa] = await db
    .select({ n: count() })
    .from(user)
    .where(eq(user.twoFactorEnabled, false));
  const [labelled] = await db
    .select({ n: count() })
    .from(campaigns)
    .where(
      and(
        ne(campaigns.status, "Clôturée"),
        ne(campaigns.gmailLabel, ""),
        isNull(campaigns.deletedAt),
      ),
    );
  const nRecruiters = recruiters?.n ?? 0;
  const nWithout2fa = without2fa?.n ?? 0;
  const nLabelled = labelled?.n ?? 0;
  return [
    s.ia.provider === "ollama"
      ? {
          id: "ia",
          label: "Modèle local (Ollama) installé et testé",
          done: !!s.ia.lastTest?.ok,
          detail: s.ia.lastTest?.ok
            ? `Modèle ${s.ia.ollamaModel} prêt sur cet ordinateur.`
            : "Cliquez sur « Tester » pour vérifier Ollama.",
          section: "ia",
        }
      : {
          id: "ia",
          label: "Clé OpenAI enregistrée et testée",
          done: pub.ia.apiKey.set && !!s.ia.lastTest?.ok,
          detail: !pub.ia.apiKey.set
            ? "Aucune clé enregistrée."
            : s.ia.lastTest?.ok
              ? `Modèle ${s.ia.model} joignable.`
              : "Cliquez sur « Tester » pour vérifier la clé.",
          section: "ia",
        },
    {
      id: "criteres",
      label: "Critères par défaut vérifiés (diplômes, équivalences)",
      done: s.criteres.reviewed,
      detail: s.criteres.reviewed ? "Vérifiés." : "Relisez-les puis enregistrez la section.",
      section: "criteres",
    },
    {
      id: "gmail",
      label: "Boîte Gmail connectée",
      done: !!s.gmail.address && pub.gmail.appPassword.set && !!s.gmail.lastTest?.ok,
      detail: !s.gmail.address
        ? "Adresse et mot de passe d'application à renseigner."
        : s.gmail.lastTest?.ok
          ? `Connexion réussie à ${s.gmail.address}.`
          : "Cliquez sur « Tester la connexion ».",
      section: "gmail",
    },
    {
      id: "campagnes",
      label: "Une campagne ouverte reliée à un libellé Gmail",
      done: nLabelled > 0,
      detail:
        nLabelled > 0
          ? `${nLabelled} campagne(s) reliée(s).`
          : "Indiquez le libellé dans une campagne.",
      section: "campagnes",
    },
    {
      id: "comptes",
      label: "Comptes des 2 recruteuses créés",
      done: nRecruiters >= 2,
      detail: `${nRecruiters} compte(s) recruteur.`,
      section: "utilisateurs",
    },
    {
      id: "2fa",
      label: "Double authentification activée pour tous les comptes",
      done: nWithout2fa === 0,
      detail:
        nWithout2fa === 0
          ? "Tous les comptes sont protégés."
          : `${nWithout2fa} compte(s) sans double authentification.`,
      section: "securite",
    },
  ];
}

export const getSettingsPage = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async () => ({
    settings: await getPublicSettings(),
    setup: await computeSetup(),
    // Réinitialisation de démonstration : jamais sur une base de production.
    demoAvailable: !process.env["DATABASE_URL"],
  }));

export const getSetupChecklist = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(() => computeSetup());

export const saveOrganisation = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(organisationSchema)
  .handler(async ({ data, context }) => {
    await writeSection("organisation", data, context.user.id);
    await logSettings("organisation", context.user.id);
  });

export const saveIa = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(iaSchema)
  .handler(async ({ data, context }) => {
    const current = (await getStoredSettings()).ia;
    const keyChanged = !!data.apiKey || !!data.clearApiKey;
    const apiKey = data.clearApiKey
      ? null
      : data.apiKey
        ? sealSecret(data.apiKey, true)
        : current.apiKey;
    const changed =
      keyChanged ||
      data.provider !== current.provider ||
      data.assistantProvider !== current.assistantProvider ||
      data.model !== current.model ||
      data.ollamaUrl !== current.ollamaUrl ||
      data.ollamaModel !== current.ollamaModel;
    await writeSection(
      "ia",
      {
        provider: data.provider,
        assistantProvider: data.assistantProvider,
        model: data.model,
        apiKey,
        ollamaUrl: data.ollamaUrl,
        ollamaModel: data.ollamaModel,
        // Un autre fournisseur, modèle, adresse ou clé doivent être testés à nouveau.
        lastTest: changed ? null : current.lastTest,
      },
      context.user.id,
    );
    await logSettings("ia", context.user.id);
  });

// Modèle local : Ollama répond-il, et le modèle est-il installé ? Aucun texte n'est envoyé.
async function testOllama(url: string, model: string) {
  try {
    const response = await fetch(new URL("/api/tags", url), {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { ok: false, message: ollamaStatusMessage(response.status, undefined, model) };
    }
    const data = (await response.json()) as { models?: { name?: string }[] };
    const names = (data.models ?? []).map((m) => m.name ?? "");
    // « mistral » désigne « mistral:latest » dans Ollama.
    const installed = names.some((n) => n === model || n === `${model}:latest`);
    if (!installed) return { ok: false, message: ollamaStatusMessage(404, undefined, model) };

    // Présent dans la liste ne veut pas dire utilisable : un modèle peut être installé et faire
    // tomber le moteur au chargement (ministral-3:3b, exit 0xe06d7363, constaté sur ce poste).
    // On demande donc une génération minuscule — quatre jetons, aucun texte du client — et c'est
    // elle qui décide. Le premier chargement d'un modèle prend une vingtaine de secondes.
    const essai = await fetch(new URL("/api/generate", url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        prompt: "Réponds : ok",
        stream: false,
        options: { num_predict: 4 },
      }),
      signal: AbortSignal.timeout(120_000),
    });
    const resultat = (await essai.json().catch(() => ({}))) as {
      error?: string;
      eval_count?: number;
      eval_duration?: number;
    };
    if (!essai.ok || resultat.error) {
      return {
        ok: false,
        message: `Le modèle ${model} est installé mais ne répond pas (${resultat.error ?? `code ${essai.status}`}). L'application ne peut pas l'utiliser : choisissez-en un autre.`,
      };
    }
    const secondes = (resultat.eval_duration ?? 0) / 1e9;
    const debit = secondes > 0 ? ((resultat.eval_count ?? 0) / secondes).toFixed(1) : "?";
    return {
      ok: true,
      message: `Le modèle ${model} répond sur cet ordinateur (${debit} jetons/s).`,
    };
  } catch (error) {
    return { ok: false, message: ollamaNetworkMessage(error, url) };
  }
}

export const testAi = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .handler(async () => {
    const config = await getAiConfig();
    if (config.provider === "ollama") {
      const result = await testOllama(config.ollama.url, config.ollama.model);
      await patchSection("ia", { lastTest: { at: new Date().toISOString(), ...result } });
      return result;
    }
    const { apiKey, model } = config.openai;
    let result: { ok: boolean; message: string };
    if (!apiKey) {
      result = { ok: false, message: "Aucune clé enregistrée." };
    } else {
      try {
        // Appel minimal : vérifie la clé et l'accès au modèle, sans envoyer de donnée.
        await new OpenAI({ apiKey, timeout: 15_000, maxRetries: 0 }).models.retrieve(model);
        result = { ok: true, message: `Clé valide, modèle ${model} accessible.` };
      } catch (error) {
        const status = (error as { status?: number }).status;
        result = {
          ok: false,
          message:
            status === 401
              ? "Clé refusée par OpenAI."
              : status === 404
                ? `Le modèle « ${model} » n'est pas accessible avec cette clé.`
                : "OpenAI ne répond pas. Vérifiez la connexion internet.",
        };
      }
    }
    await patchSection("ia", { lastTest: { at: new Date().toISOString(), ...result } });
    return result;
  });

export const saveCriteres = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(criteresSchema)
  .handler(async ({ data, context }) => {
    await writeSection("criteres", { ...data, reviewed: true }, context.user.id);
    await logSettings("criteres", context.user.id);
  });

export const saveNotation = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(notationSchema)
  .handler(async ({ data, context }) => {
    const refused = refusedAxis(data.axes);
    if (refused) throw new Error(refused);
    await writeSection("notation", data, context.user.id);
    await logSettings("notation", context.user.id);
  });

export const saveGmail = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(gmailSchema)
  .handler(async ({ data, context }) => {
    const current = (await getStoredSettings()).gmail;
    const changed =
      !!data.appPassword || !!data.clearAppPassword || data.address !== current.address;
    const appPassword = data.clearAppPassword
      ? null
      : data.appPassword
        ? sealSecret(data.appPassword.replace(/\s+/g, ""), false)
        : current.appPassword;
    await writeSection(
      "gmail",
      {
        ...current,
        address: data.address,
        appPassword,
        frequency: data.frequency,
        importedLabel: data.importedLabel,
        lastTest: changed ? null : current.lastTest,
        labels: changed ? [] : current.labels,
      },
      context.user.id,
    );
    await logSettings("gmail", context.user.id);
  });

export const saveSecurite = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(securiteSchema)
  .handler(async ({ data, context }) => {
    if (data.require2fa && !context.user.twoFactorEnabled) {
      throw new Error(
        "Configurez d'abord la double authentification sur votre propre compte (Mon compte).",
      );
    }
    await writeSection("securite", data, context.user.id);
    await logSettings("securite", context.user.id);
  });
