import { createServerFn } from "@tanstack/react-start";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  isNull,
  like,
  max,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import {
  campaignFormSchema,
  campaignIdSchema,
  campaignUpdateSchema,
  criterionIdSchema,
  criterionSaveSchema,
  criterionToggleSchema,
  shortlistSchema,
} from "@/lib/campaign-schema";
import { candidateCode } from "@/lib/candidate-types";
import {
  MAX_CRITERIA,
  applyInstructionSchema,
  type ReanalysisTarget,
} from "@/lib/instruction-schema";
import { campaignAxes, scoreAxesSchema, summarizeAxes, type ScoreAxis } from "@/lib/scoring";
import { refusedAxis } from "@/server/axes";
import { getDb, type Db } from "@/server/db/client";
import { logEvent } from "@/server/events";
import { getStoredSettings } from "@/server/settings";
import { requireUser } from "./auth";
import { campaigns, candidates, criteria } from "@/server/db/schema";

export const listCampaigns = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => {
    const db = await getDb();
    return db
      .select({
        ...getTableColumns(campaigns),
        cvCount: count(candidates.id),
        analyzedCount:
          sql<number>`count(*) filter (where ${candidates.status} = 'analyse' and not ${candidates.eliminated})`.mapWith(
            Number,
          ),
        pendingCount:
          sql<number>`count(*) filter (where ${candidates.status} in ('a_relire', 'erreur', 'illisible'))`.mapWith(
            Number,
          ),
      })
      .from(campaigns)
      .leftJoin(
        candidates,
        and(eq(candidates.campaignId, campaigns.id), isNull(candidates.deletedAt)),
      )
      .where(isNull(campaigns.deletedAt))
      .groupBy(campaigns.id)
      .orderBy(desc(campaigns.openedAt), asc(campaigns.title));
  });

export const getCampaign = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.string().min(1))
  .handler(async ({ data: id }) => {
    const db = await getDb();
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, id), isNull(campaigns.deletedAt)));
    if (!campaign) return null;
    const list = await db
      .select()
      .from(criteria)
      .where(eq(criteria.campaignId, id))
      .orderBy(asc(criteria.position));
    return { ...campaign, criteria: list };
  });

function slugify(text: string) {
  return (
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "campagne"
  );
}

export const createCampaign = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(campaignFormSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const base = slugify(data.title);
    const taken = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(or(eq(campaigns.id, base), like(campaigns.id, `${base}-%`)));
    const ids = new Set(taken.map((t) => t.id));
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;

    // Critères et axes de notation par défaut définis dans les Paramètres, modifiables ensuite
    // campagne par campagne.
    const settings = await getStoredSettings();
    const defaults = settings.criteres.items;
    await db.transaction(async (tx) => {
      await tx.insert(campaigns).values({ id, ...data, scoreAxes: settings.notation.axes });
      if (defaults.length > 0) {
        await tx
          .insert(criteria)
          .values(defaults.map((c, position) => ({ ...c, campaignId: id, position })));
      }
    });
    await logEvent(db, {
      type: "campagne_creee",
      actorId: context.user.id,
      campaignId: id,
      details: { campaignTitle: data.title },
    });
    return { id };
  });

async function campaignTitle(db: Db, id: string) {
  const [row] = await db
    .select({ title: campaigns.title })
    .from(campaigns)
    .where(eq(campaigns.id, id));
  return row?.title ?? null;
}

export const updateCampaign = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(campaignUpdateSchema)
  .handler(async ({ data: { id, ...values }, context }) => {
    const db = await getDb();
    await db.update(campaigns).set(values).where(eq(campaigns.id, id));
    await logEvent(db, {
      type: "campagne_modifiee",
      actorId: context.user.id,
      campaignId: id,
      details: { campaignTitle: values.title, status: values.status },
    });
  });

// Corbeille : la campagne et ses CV encore visibles reçoivent la même date, ce qui permet de
// restaurer exactement ce qui est parti avec elle (un CV mis à la corbeille avant y reste).
export const trashCampaign = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(campaignIdSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const now = new Date();
    // Uniquement `tx` dans la transaction (PGlite).
    const result = await db.transaction(async (tx) => {
      const [campaign] = await tx
        .update(campaigns)
        .set({ deletedAt: now })
        .where(and(eq(campaigns.id, data.id), isNull(campaigns.deletedAt)))
        .returning({ title: campaigns.title });
      if (!campaign) return null;
      const moved = await tx
        .update(candidates)
        .set({ deletedAt: now })
        .where(and(eq(candidates.campaignId, data.id), isNull(candidates.deletedAt)))
        .returning({ id: candidates.id });
      return { title: campaign.title, count: moved.length };
    });
    if (!result) return;
    await logEvent(db, {
      type: "campagne_corbeille",
      actorId: context.user.id,
      campaignId: data.id,
      details: { campaignTitle: result.title, count: result.count },
    });
  });

export const restoreCampaign = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(campaignIdSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const title = await db.transaction(async (tx) => {
      const [campaign] = await tx
        .select({ title: campaigns.title, deletedAt: campaigns.deletedAt })
        .from(campaigns)
        .where(eq(campaigns.id, data.id));
      if (!campaign?.deletedAt) return null;
      await tx
        .update(candidates)
        .set({ deletedAt: null })
        .where(
          and(eq(candidates.campaignId, data.id), eq(candidates.deletedAt, campaign.deletedAt)),
        );
      await tx.update(campaigns).set({ deletedAt: null }).where(eq(campaigns.id, data.id));
      return campaign.title;
    });
    if (!title) return;
    await logEvent(db, {
      type: "campagne_restauree",
      actorId: context.user.id,
      campaignId: data.id,
      details: { campaignTitle: title },
    });
  });

// Suppression définitive (avec ses critères et tous ses CV), depuis la corbeille seulement.
export const deleteCampaign = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(campaignIdSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const [row] = await db
      .select({ title: campaigns.title, deletedAt: campaigns.deletedAt })
      .from(campaigns)
      .where(eq(campaigns.id, data.id));
    if (!row) return;
    if (!row.deletedAt) throw new Error("Mettez d'abord cette campagne à la corbeille.");
    const title = row.title;
    await db.delete(campaigns).where(eq(campaigns.id, data.id));
    // La campagne n'existe plus : seul son intitulé reste dans le journal.
    await logEvent(db, {
      type: "campagne_supprimee",
      actorId: context.user.id,
      details: { campaignTitle: title },
    });
  });

export const setShortlistSize = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(shortlistSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    await db.update(campaigns).set({ shortlistSize: data.size }).where(eq(campaigns.id, data.id));
    await logEvent(db, {
      type: "shortlist_modifiee",
      actorId: context.user.id,
      campaignId: data.id,
      details: { campaignTitle: await campaignTitle(db, data.id), size: data.size },
    });
  });

// Axes de score de la campagne (ajout, retrait, libellé, ce que l'IA évalue, pondération).
export const updateScoreAxes = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().min(1), axes: scoreAxesSchema }))
  .handler(async ({ data, context }) => {
    const refused = refusedAxis(data.axes);
    if (refused) throw new Error(refused);
    const db = await getDb();
    const [row] = await db
      .update(campaigns)
      .set({ scoreAxes: data.axes })
      .where(and(eq(campaigns.id, data.id), isNull(campaigns.deletedAt)))
      .returning({ title: campaigns.title });
    if (!row) throw new Error("Campagne introuvable.");
    await logEvent(db, {
      type: "ponderation_modifiee",
      actorId: context.user.id,
      campaignId: data.id,
      details: { campaignTitle: row.title, summary: summarizeAxes(data.axes) },
    });
  });

async function logCriterion(
  db: Db,
  actorId: string,
  campaignId: string,
  label: string,
  action: string,
) {
  await logEvent(db, {
    type: "criteres_modifies",
    actorId,
    campaignId,
    details: { campaignTitle: await campaignTitle(db, campaignId), label, action },
  });
}

export const saveCriterion = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(criterionSaveSchema)
  .handler(async ({ data: { id, campaignId, ...values }, context }) => {
    const db = await getDb();
    if (id) {
      await db.update(criteria).set(values).where(eq(criteria.id, id));
      await logCriterion(db, context.user.id, campaignId, values.label, "modifié");
      return;
    }
    const [row] = await db
      .select({ last: max(criteria.position) })
      .from(criteria)
      .where(eq(criteria.campaignId, campaignId));
    await db.insert(criteria).values({ ...values, campaignId, position: (row?.last ?? -1) + 1 });
    await logCriterion(db, context.user.id, campaignId, values.label, "ajouté");
  });

async function criterionInfo(db: Db, id: string) {
  const [row] = await db
    .select({ label: criteria.label, campaignId: criteria.campaignId })
    .from(criteria)
    .where(eq(criteria.id, id));
  return row ?? null;
}

export const toggleCriterion = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(criterionToggleSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    await db.update(criteria).set({ enabled: data.enabled }).where(eq(criteria.id, data.id));
    const info = await criterionInfo(db, data.id);
    if (info) {
      const action = data.enabled ? "activé" : "désactivé";
      await logCriterion(db, context.user.id, info.campaignId, info.label, action);
    }
  });

export const deleteCriterion = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(criterionIdSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const info = await criterionInfo(db, data.id);
    await db.delete(criteria).where(eq(criteria.id, data.id));
    if (info) await logCriterion(db, context.user.id, info.campaignId, info.label, "supprimé");
  });

const normalizeLabel = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Changements proposés à partir d'une consigne (functions/instructions.ts) puis validés par la
// recruteuse : tout est appliqué d'un coup, ou rien si les critères ont changé entre-temps.
export const applyInstructionChanges = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(applyInstructionSchema)
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const { campaignId } = data;
    const ofCampaign = (id: string) =>
      and(eq(criteria.id, id), eq(criteria.campaignId, campaignId));

    // Uniquement `tx` dans la transaction : avec PGlite, un appel à `db` y attendrait sans fin.
    const { title, logs, newAxes } = await db.transaction(async (tx) => {
      const [campaign] = await tx
        .select({ title: campaigns.title, scoreAxes: campaigns.scoreAxes })
        .from(campaigns)
        .where(and(eq(campaigns.id, campaignId), isNull(campaigns.deletedAt)));
      if (!campaign) throw new Error("Campagne introuvable.");
      const existing = await tx.select().from(criteria).where(eq(criteria.campaignId, campaignId));
      const byId = new Map(existing.map((c) => [c.id, c]));
      if (data.changes.some((c) => c.action !== "ajouter" && !byId.has(c.id))) {
        throw new Error("Les critères ont changé entre-temps : relancez la proposition.");
      }

      // Noms après application, pour refuser un ajout en double (double clic, autre onglet…).
      const names = new Map(existing.map((c) => [c.id, normalizeLabel(c.label)]));
      for (const c of data.changes) {
        if (c.action === "supprimer") names.delete(c.id);
        else if (c.action === "modifier") names.set(c.id, normalizeLabel(c.label));
      }
      const taken = new Set(names.values());
      const additions = data.changes.filter((c) => c.action === "ajouter");
      for (const c of additions) {
        if (taken.has(normalizeLabel(c.label)))
          throw new Error(`Le critère « ${c.label} » existe déjà.`);
        taken.add(normalizeLabel(c.label));
      }
      if (names.size + additions.length > MAX_CRITERIA) {
        throw new Error(`${MAX_CRITERIA} critères au maximum par campagne.`);
      }

      const logs: { label: string; action: string }[] = [];
      let position = Math.max(-1, ...existing.map((c) => c.position)) + 1;
      for (const change of data.changes) {
        if (change.action === "supprimer") {
          await tx.delete(criteria).where(ofCampaign(change.id));
          logs.push({ label: byId.get(change.id)?.label ?? "", action: "supprimé" });
        } else if (change.action === "modifier") {
          const { action, id, ...values } = change;
          const before = byId.get(id);
          await tx.update(criteria).set(values).where(ofCampaign(id));
          const onlyEnabled =
            before !== undefined &&
            before.enabled !== values.enabled &&
            before.kind === values.kind &&
            before.label === values.label &&
            before.value === values.value &&
            before.eliminatory === values.eliminatory;
          const verb = onlyEnabled ? (values.enabled ? "activé" : "désactivé") : "modifié";
          logs.push({ label: values.label, action: verb });
        } else {
          const { action, ...values } = change;
          await tx.insert(criteria).values({ ...values, campaignId, position: position++ });
          logs.push({ label: values.label, action: "ajouté" });
        }
      }
      // Nouvelle pondération des axes existants (la liste des axes doit être la même).
      let newAxes: ScoreAxis[] | null = null;
      if (data.weights) {
        const axes = campaignAxes(campaign);
        const weights = new Map(data.weights.map((w) => [w.id, w.weight]));
        if (axes.length !== weights.size || axes.some((a) => !weights.has(a.id))) {
          throw new Error("Les axes de notation ont changé entre-temps : relancez la proposition.");
        }
        newAxes = axes.map((a) => ({ ...a, weight: weights.get(a.id) ?? a.weight }));
        await tx.update(campaigns).set({ scoreAxes: newAxes }).where(eq(campaigns.id, campaignId));
      }
      if (data.shortlistSize !== null) {
        await tx
          .update(campaigns)
          .set({ shortlistSize: data.shortlistSize })
          .where(eq(campaigns.id, campaignId));
      }
      return { title: campaign.title, logs, newAxes };
    });

    const base = { actorId: context.user.id, campaignId };
    for (const log of logs) {
      await logEvent(db, {
        ...base,
        type: "criteres_modifies",
        details: { campaignTitle: title, ...log, source: "consigne" },
      });
    }
    if (newAxes) {
      await logEvent(db, {
        ...base,
        type: "ponderation_modifiee",
        details: { campaignTitle: title, summary: summarizeAxes(newAxes), source: "consigne" },
      });
    }
    if (data.shortlistSize !== null) {
      await logEvent(db, {
        ...base,
        type: "shortlist_modifiee",
        details: { campaignTitle: title, size: data.shortlistSize, source: "consigne" },
      });
    }

    // Les CV déjà analysés ne tiennent compte des nouveaux critères qu'après une réanalyse.
    const analyzed =
      data.changes.length === 0
        ? []
        : await db
            .select({ id: candidates.id, seq: candidates.seq })
            .from(candidates)
            .where(
              and(
                eq(candidates.campaignId, campaignId),
                eq(candidates.status, "analyse"),
                isNull(candidates.deletedAt),
              ),
            )
            .orderBy(asc(candidates.seq));
    const toReanalyze: ReanalysisTarget[] = analyzed.map((r) => ({
      id: r.id,
      code: candidateCode(r.seq),
    }));
    return { criteriaChanged: data.changes.length > 0, toReanalyze };
  });
