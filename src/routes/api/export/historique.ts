import { createFileRoute } from "@tanstack/react-router";
import { desc, eq } from "drizzle-orm";
import { describeEvent, eventText } from "@/lib/pipeline";
import { getAuthorizedUser } from "@/server/auth";
import { csvResponse, formatDate, toCsv } from "@/server/csv";
import { getDb } from "@/server/db/client";
import { campaigns, events, user } from "@/server/db/schema";

// Export Excel du journal complet (24 derniers mois au plus, comme les CV).
export const Route = createFileRoute("/api/export/historique")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await getAuthorizedUser(request.headers)))
          return new Response("Non autorisé", { status: 401 });
        const db = await getDb();
        const rows = await db
          .select({
            createdAt: events.createdAt,
            type: events.type,
            details: events.details,
            actorName: user.name,
            campaignTitle: campaigns.title,
          })
          .from(events)
          .leftJoin(user, eq(user.id, events.actorId))
          .leftJoin(campaigns, eq(campaigns.id, events.campaignId))
          .orderBy(desc(events.createdAt));

        const header = ["Date", "Personne", "Action", "Campagne", "Candidat", "Texte"];
        const lines = rows.map((r) => [
          formatDate(r.createdAt),
          r.actorName ?? "",
          describeEvent(r.type, r.details),
          r.campaignTitle ??
            (typeof r.details["campaignTitle"] === "string" ? r.details["campaignTitle"] : ""),
          typeof r.details["code"] === "string" ? r.details["code"] : "",
          eventText(r.details),
        ]);
        const stamp = new Date().toISOString().slice(0, 10);
        return csvResponse(`historique-${stamp}.csv`, toCsv([header, ...lines]));
      },
    },
  },
});
