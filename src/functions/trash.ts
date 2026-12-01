import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { candidateCode } from "@/lib/candidate-types";
import { getDb } from "@/server/db/client";
import { campaigns, candidates } from "@/server/db/schema";
import { logEvent } from "@/server/events";
import { purgeExpired } from "@/server/purge";
import { requireUser } from "./auth";

// Corbeille : campagnes (avec leurs CV) et CV mis à la corbeille un par un. Restauration et
// suppression définitive sont dans campaigns.ts et candidates.ts ; vidage automatique dans purge.ts.

export const listTrash = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => {
    await purgeExpired();
    const db = await getDb();
    const trashedCampaigns = await db
      .select({
        id: campaigns.id,
        title: campaigns.title,
        location: campaigns.location,
        deletedAt: campaigns.deletedAt,
        cvCount:
          sql<number>`(select count(*) from "candidates" where "candidates"."campaign_id" = "campaigns"."id")`.mapWith(
            Number,
          ),
      })
      .from(campaigns)
      .where(isNotNull(campaigns.deletedAt))
      .orderBy(desc(campaigns.deletedAt));
    // CV mis à la corbeille seuls (ceux d'une campagne à la corbeille sont rangés avec elle).
    const trashedCandidates = await db
      .select({
        id: candidates.id,
        seq: candidates.seq,
        fileName: candidates.fileName,
        status: candidates.status,
        deletedAt: candidates.deletedAt,
        campaignTitle: campaigns.title,
      })
      .from(candidates)
      .innerJoin(campaigns, eq(campaigns.id, candidates.campaignId))
      .where(and(isNotNull(candidates.deletedAt), isNull(campaigns.deletedAt)))
      .orderBy(desc(candidates.deletedAt));
    return { campaigns: trashedCampaigns, candidates: trashedCandidates };
  });

export const emptyTrash = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = await getDb();
    // Uniquement `tx` dans la transaction (PGlite).
    const gone = await db.transaction(async (tx) => {
      const cvs = await tx
        .delete(candidates)
        .where(isNotNull(candidates.deletedAt))
        .returning({ seq: candidates.seq, campaignId: candidates.campaignId });
      const camps = await tx
        .delete(campaigns)
        .where(isNotNull(campaigns.deletedAt))
        .returning({ id: campaigns.id, title: campaigns.title });
      return { cvs, camps };
    });
    // Traces conservées sans les CV : seuls les codes et les intitulés apparaissent.
    const removed = new Set(gone.camps.map((c) => c.id));
    for (const cv of gone.cvs) {
      await logEvent(db, {
        type: "cv_supprime",
        actorId: context.user.id,
        campaignId: removed.has(cv.campaignId) ? null : cv.campaignId,
        details: { code: candidateCode(cv.seq) },
      });
    }
    for (const c of gone.camps) {
      await logEvent(db, {
        type: "campagne_supprimee",
        actorId: context.user.id,
        details: { campaignTitle: c.title },
      });
    }
    return { campaigns: gone.camps.length, candidates: gone.cvs.length };
  });
