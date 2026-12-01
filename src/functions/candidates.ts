import { createServerFn } from "@tanstack/react-start";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { findLeaks } from "@/lib/anonymize";
import { MAX_FILES_PER_UPLOAD, candidateCode } from "@/lib/candidate-types";
import { NOTE_MAX_LENGTH, candidateStages } from "@/lib/pipeline";
import { analyzeCandidateById, reanalyzeCandidateById } from "@/server/candidate-analysis";
import { getDb } from "@/server/db/client";
import { campaigns, candidates, criteria, events, user } from "@/server/db/schema";
import { logEvent } from "@/server/events";
import { ingestCv } from "@/server/ingest";
import { purgeExpired } from "@/server/purge";
import { requireUser } from "./auth";

// Colonnes sans données personnelles, pour les listes et la fiche anonymisée.
const publicColumns = {
  id: candidates.id,
  campaignId: candidates.campaignId,
  seq: candidates.seq,
  source: candidates.source,
  status: candidates.status,
  error: candidates.error,
  analysis: candidates.analysis,
  score: candidates.score,
  eliminated: candidates.eliminated,
  receivedAt: candidates.receivedAt,
  analyzedAt: candidates.analyzedAt,
  stage: candidates.stage,
};

export const uploadCvs = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Import invalide.");
    return data;
  })
  .handler(async ({ data, context }) => {
    const campaignId = String(data.get("campaignId") ?? "");
    const files = data.getAll("files").filter((f): f is File => f instanceof File);
    if (!campaignId) throw new Error("Choisissez une campagne.");
    if (files.length === 0) throw new Error("Aucun fichier reçu.");
    if (files.length > MAX_FILES_PER_UPLOAD)
      throw new Error(`${MAX_FILES_PER_UPLOAD} fichiers maximum par import.`);

    const db = await getDb();
    const [campaign] = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), isNull(campaigns.deletedAt)));
    if (!campaign) throw new Error("Campagne introuvable (ou dans la corbeille).");

    const results: { fileName: string; ok: boolean; message: string }[] = [];
    for (const file of files) {
      const r = await ingestCv({
        campaignId,
        fileName: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
        source: "Dépôt PDF",
        actorId: context.user.id,
      });
      results.push({ fileName: r.fileName, ok: r.ok, message: r.message });
    }
    return results;
  });

// CV qui demandent une action : relecture, erreur, texte illisible, analyse en cours.
export const listPendingCandidates = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => {
    await purgeExpired();
    const db = await getDb();
    return db
      .select({ ...publicColumns, fileName: candidates.fileName, campaignTitle: campaigns.title })
      .from(candidates)
      .innerJoin(campaigns, eq(campaigns.id, candidates.campaignId))
      .where(
        and(
          inArray(candidates.status, ["a_relire", "erreur", "illisible", "en_analyse"]),
          isNull(candidates.deletedAt),
        ),
      )
      .orderBy(asc(candidates.receivedAt));
  });

export const listCampaignCandidates = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.string().min(1))
  .handler(async ({ data: campaignId }) => {
    await purgeExpired();
    const db = await getDb();
    return db
      .select(publicColumns)
      .from(candidates)
      .where(and(eq(candidates.campaignId, campaignId), isNull(candidates.deletedAt)))
      .orderBy(asc(candidates.eliminated), desc(candidates.score), asc(candidates.seq));
  });

// Relecture : le recruteur voit la version d'origine et la version qui sera transmise à l'IA.
export const getCandidateForReview = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.string().uuid())
  .handler(async ({ data: id }) => {
    const db = await getDb();
    const [row] = await db
      .select({
        ...publicColumns,
        fileName: candidates.fileName,
        originalText: candidates.originalText,
        maskedText: candidates.maskedText,
        maskedItems: candidates.maskedItems,
        campaignTitle: campaigns.title,
      })
      .from(candidates)
      .innerJoin(campaigns, eq(campaigns.id, candidates.campaignId))
      .where(and(eq(candidates.id, id), isNull(candidates.deletedAt)));
    if (!row) return null;
    const [next] = await db
      .select({ id: candidates.id })
      .from(candidates)
      .where(
        and(
          eq(candidates.status, "a_relire"),
          isNull(candidates.deletedAt),
          sql`${candidates.id} <> ${id}`,
        ),
      )
      .orderBy(asc(candidates.receivedAt))
      .limit(1);
    return { ...row, leaks: findLeaks(row.maskedText, row.maskedItems), nextId: next?.id ?? null };
  });

export const analyzeCandidate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().uuid(),
      extraTerms: z.array(z.string().max(100)).max(50).default([]),
      // Éléments signalés comme masqués à tort (liste complète) ; absent : rien ne change.
      restoreTerms: z.array(z.string().max(300)).max(100).optional(),
    }),
  )
  .handler(({ data, context }) =>
    analyzeCandidateById(data.id, context.user.id, data.extraTerms, data.restoreTerms),
  );

// Après un changement de critères : le CV reste classé avec son analyse précédente en cas d'échec.
export const reanalyzeCandidate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(({ data, context }) => reanalyzeCandidateById(data.id, context.user.id));

export const getCandidate = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.string().uuid())
  .handler(async ({ data: id }) => {
    const db = await getDb();
    const [row] = await db
      .select({ ...publicColumns, maskedText: candidates.maskedText })
      .from(candidates)
      .where(and(eq(candidates.id, id), isNull(candidates.deletedAt)));
    return row ?? null;
  });

// Levée de l'anonymat, à la demande explicite du recruteur (pour recontacter le candidat).
export const revealIdentity = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.string().uuid())
  .handler(async ({ data: id, context }) => {
    const db = await getDb();
    const [row] = await db
      .select({
        identity: candidates.identity,
        fileName: candidates.fileName,
        seq: candidates.seq,
        campaignId: candidates.campaignId,
      })
      .from(candidates)
      .where(eq(candidates.id, id));
    if (!row) throw new Error("CV introuvable.");
    await logEvent(db, {
      type: "identite_consultee",
      actorId: context.user.id,
      campaignId: row.campaignId,
      candidateId: id,
      details: { code: candidateCode(row.seq) },
    });
    return { identity: row.identity, fileName: row.fileName };
  });

// Corbeille : le CV disparaît des listes et peut être restauré pendant TRASH_DAYS jours.
export const trashCandidate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.string().uuid())
  .handler(async ({ data: id, context }) => {
    const db = await getDb();
    const [row] = await db
      .update(candidates)
      .set({ deletedAt: new Date() })
      .where(and(eq(candidates.id, id), isNull(candidates.deletedAt)))
      .returning({ seq: candidates.seq, campaignId: candidates.campaignId });
    if (!row) return;
    await logEvent(db, {
      type: "cv_corbeille",
      actorId: context.user.id,
      campaignId: row.campaignId,
      candidateId: id,
      details: { code: candidateCode(row.seq) },
    });
  });

export const restoreCandidate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.string().uuid())
  .handler(async ({ data: id, context }) => {
    const db = await getDb();
    const [row] = await db
      .select({
        seq: candidates.seq,
        campaignId: candidates.campaignId,
        trashed: campaigns.deletedAt,
      })
      .from(candidates)
      .innerJoin(campaigns, eq(campaigns.id, candidates.campaignId))
      .where(eq(candidates.id, id));
    if (!row) throw new Error("CV introuvable.");
    if (row.trashed) throw new Error("Restaurez d'abord sa campagne, qui est dans la corbeille.");
    await db.update(candidates).set({ deletedAt: null }).where(eq(candidates.id, id));
    await logEvent(db, {
      type: "cv_restaure",
      actorId: context.user.id,
      campaignId: row.campaignId,
      candidateId: id,
      details: { code: candidateCode(row.seq) },
    });
  });

// Suppression définitive, depuis la corbeille seulement.
export const deleteCandidate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.string().uuid())
  .handler(async ({ data: id, context }) => {
    const db = await getDb();
    const [row] = await db
      .select({
        seq: candidates.seq,
        campaignId: candidates.campaignId,
        deletedAt: candidates.deletedAt,
      })
      .from(candidates)
      .where(eq(candidates.id, id));
    if (!row) return;
    if (!row.deletedAt) throw new Error("Mettez d'abord ce CV à la corbeille.");
    await db.delete(candidates).where(eq(candidates.id, id));
    // Trace conservée sans le CV : seul le code apparaît.
    await logEvent(db, {
      type: "cv_supprime",
      actorId: context.user.id,
      campaignId: row.campaignId,
      details: { code: candidateCode(row.seq) },
    });
  });

export const setCandidateStage = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().uuid(), stage: z.enum(candidateStages) }))
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const [row] = await db
      .select({ seq: candidates.seq, campaignId: candidates.campaignId, stage: candidates.stage })
      .from(candidates)
      .where(eq(candidates.id, data.id));
    if (!row) throw new Error("CV introuvable.");
    if (row.stage === data.stage) return;
    await db.update(candidates).set({ stage: data.stage }).where(eq(candidates.id, data.id));
    await logEvent(db, {
      type: "etape",
      actorId: context.user.id,
      campaignId: row.campaignId,
      candidateId: data.id,
      details: { code: candidateCode(row.seq), from: row.stage, to: data.stage },
    });
  });

export const addCandidateNote = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().uuid(),
      kind: z.enum(["commentaire", "note_entretien"]),
      text: z
        .string()
        .trim()
        .min(1, "Écrivez votre note.")
        .max(NOTE_MAX_LENGTH, `${NOTE_MAX_LENGTH} caractères maximum.`),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = await getDb();
    const [row] = await db
      .select({ seq: candidates.seq, campaignId: candidates.campaignId })
      .from(candidates)
      .where(eq(candidates.id, data.id));
    if (!row) throw new Error("CV introuvable.");
    await logEvent(db, {
      type: data.kind,
      actorId: context.user.id,
      campaignId: row.campaignId,
      candidateId: data.id,
      details: { code: candidateCode(row.seq), text: data.text },
    });
  });

// Parcours d'un candidat, du plus récent au plus ancien.
export const listCandidateEvents = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.string().uuid())
  .handler(async ({ data: id }) => {
    const db = await getDb();
    return db
      .select({
        id: events.id,
        createdAt: events.createdAt,
        type: events.type,
        details: events.details,
        actorName: user.name,
      })
      .from(events)
      .leftJoin(user, eq(user.id, events.actorId))
      .where(eq(events.candidateId, id))
      .orderBy(desc(events.createdAt));
  });
