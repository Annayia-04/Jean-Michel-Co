import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { candidateCode, cvContentType } from "@/lib/candidate-types";
import { getAuthorizedUser } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { candidates } from "@/server/db/schema";
import { logEvent } from "@/server/events";

// Téléchargement du CV d'origine (non anonymisé), réservé aux personnes connectées.
// Chaque ouverture est inscrite dans l'historique du candidat.
export const Route = createFileRoute("/api/cv/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const viewer = await getAuthorizedUser(request.headers);
        if (!viewer) return new Response("Non autorisé", { status: 401 });
        if (!/^[0-9a-f-]{36}$/i.test(params.id))
          return new Response("Introuvable", { status: 404 });
        const db = await getDb();
        const [row] = await db
          .select({
            fileName: candidates.fileName,
            fileData: candidates.fileData,
            seq: candidates.seq,
            campaignId: candidates.campaignId,
          })
          .from(candidates)
          .where(eq(candidates.id, params.id));
        if (!row) return new Response("Introuvable", { status: 404 });
        await logEvent(db, {
          type: "cv_ouvert",
          actorId: viewer.id,
          campaignId: row.campaignId,
          candidateId: params.id,
          details: { code: candidateCode(row.seq) },
        });
        const safeName = row.fileName.replace(/[^\p{L}\p{N} ._-]/gu, "_");
        const type = cvContentType(row.fileName);
        // Le PDF s'affiche dans le navigateur ; un document Word ou LibreOffice se télécharge.
        const disposition = type === "application/pdf" ? "inline" : "attachment";
        return new Response(new Uint8Array(row.fileData), {
          headers: {
            "content-type": type,
            "content-disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(safeName)}`,
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
          },
        });
      },
    },
  },
});
