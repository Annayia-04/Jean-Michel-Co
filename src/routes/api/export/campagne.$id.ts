import { createFileRoute } from "@tanstack/react-router";
import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { candidateCode, candidateStatusLabels } from "@/lib/candidate-types";
import { campaignAxes, scoreBreakdown } from "@/lib/scoring";
import { stageLabels } from "@/lib/pipeline";
import { getAuthorizedUser } from "@/server/auth";
import { csvResponse, formatDate, toCsv } from "@/server/csv";
import { getDb } from "@/server/db/client";
import { campaigns, candidates, events } from "@/server/db/schema";

// Export Excel des candidats d'une campagne (codes anonymes, sans nom ni coordonnées).
export const Route = createFileRoute("/api/export/campagne/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (!(await getAuthorizedUser(request.headers)))
          return new Response("Non autorisé", { status: 401 });
        const db = await getDb();
        const [campaign] = await db
          .select()
          .from(campaigns)
          .where(and(eq(campaigns.id, params.id), isNull(campaigns.deletedAt)));
        if (!campaign) return new Response("Introuvable", { status: 404 });

        const rows = await db
          .select({
            id: candidates.id,
            seq: candidates.seq,
            status: candidates.status,
            stage: candidates.stage,
            analysis: candidates.analysis,
            eliminated: candidates.eliminated,
            receivedAt: candidates.receivedAt,
            analyzedAt: candidates.analyzedAt,
          })
          .from(candidates)
          .where(and(eq(candidates.campaignId, params.id), isNull(candidates.deletedAt)))
          .orderBy(asc(candidates.seq));

        const noteCounts = new Map<string, number>();
        if (rows.length > 0) {
          const counts = await db
            .select({ candidateId: events.candidateId, n: count() })
            .from(events)
            .where(
              and(
                inArray(
                  events.candidateId,
                  rows.map((r) => r.id),
                ),
                inArray(events.type, ["commentaire", "note_entretien"]),
              ),
            )
            .groupBy(events.candidateId);
          for (const c of counts) if (c.candidateId) noteCounts.set(c.candidateId, c.n);
        }

        const axes = campaignAxes(campaign);
        const header = [
          "Code",
          "Statut",
          "Étape",
          "Score /100",
          ...axes.map((a) => `${a.label} (/${a.weight})`),
          "Critère éliminatoire non rempli",
          "Diplôme",
          "Expérience (ans)",
          "Plus longue inactivité (mois)",
          "Reçu le",
          "Analysé le",
          "Commentaires et notes",
        ];
        const lines = rows.map((r) => {
          const a = r.analysis;
          const breakdown = a ? scoreBreakdown(a.scores, axes) : null;
          return [
            candidateCode(r.seq),
            candidateStatusLabels[r.status],
            r.stage ? stageLabels[r.stage] : "",
            breakdown ? breakdown.total : "",
            ...axes.map((_, i) => {
              const row = breakdown?.rows[i];
              return row && row.score !== null ? row.points : "";
            }),
            a ? (r.eliminated ? "Oui" : "Non") : "",
            a?.mainDegree ?? "",
            a?.yearsExperience ?? "",
            a?.longestGapMonths ?? "",
            formatDate(r.receivedAt),
            formatDate(r.analyzedAt),
            noteCounts.get(r.id) ?? 0,
          ];
        });
        return csvResponse(`candidats-${campaign.id}.csv`, toCsv([header, ...lines]));
      },
    },
  },
});
