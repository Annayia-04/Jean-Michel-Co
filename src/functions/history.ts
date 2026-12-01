import { createServerFn } from "@tanstack/react-start";
import { and, count, desc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { campaigns, candidates, events, user } from "@/server/db/schema";
import { requireUser } from "./auth";

// Tableau de bord : ce qui demande une action, et les dernières actions de l'équipe.
export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => {
    const db = await getDb();
    // Les CV à la corbeille (et ceux des campagnes à la corbeille) ne comptent pas.
    const countWhere = async (where: SQL | undefined) => {
      const [row] = await db
        .select({ n: count() })
        .from(candidates)
        .where(and(isNull(candidates.deletedAt), where));
      return row?.n ?? 0;
    };
    const [toReview, problems, toProcess, interviews, recent] = await Promise.all([
      countWhere(eq(candidates.status, "a_relire")),
      countWhere(inArray(candidates.status, ["erreur", "illisible"])),
      countWhere(
        and(
          eq(candidates.status, "analyse"),
          eq(candidates.stage, "a_traiter"),
          eq(candidates.eliminated, false),
        ),
      ),
      countWhere(eq(candidates.stage, "entretien")),
      db
        .select({
          id: events.id,
          createdAt: events.createdAt,
          type: events.type,
          details: events.details,
          candidateId: events.candidateId,
          actorName: user.name,
        })
        .from(events)
        .leftJoin(user, eq(user.id, events.actorId))
        .orderBy(desc(events.createdAt))
        .limit(6),
    ]);
    return { toReview, problems, toProcess, interviews, recent };
  });

export const HISTORY_PAGE_SIZE = 300;

// Journal des actions, du plus récent au plus ancien.
export const listEvents = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ limit: z.number().int().min(1).max(1000).default(HISTORY_PAGE_SIZE) }))
  .handler(async ({ data }) => {
    const db = await getDb();
    return db
      .select({
        id: events.id,
        createdAt: events.createdAt,
        type: events.type,
        details: events.details,
        campaignId: events.campaignId,
        candidateId: events.candidateId,
        actorName: user.name,
        campaignTitle: campaigns.title,
      })
      .from(events)
      .leftJoin(user, eq(user.id, events.actorId))
      .leftJoin(campaigns, eq(campaigns.id, events.campaignId))
      .orderBy(desc(events.createdAt))
      .limit(data.limit);
  });
