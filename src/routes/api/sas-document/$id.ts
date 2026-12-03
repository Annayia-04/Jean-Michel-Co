import { createFileRoute } from "@tanstack/react-router";
import { and, eq, isNull } from "drizzle-orm";
import { getAuthorizedUser } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { sasDocuments } from "@/server/db/schema";

// Téléchargement du fichier d'origine d'un document stocké depuis le Sas, réservé aux personnes connectées.

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  odt: "application/vnd.oasis.opendocument.text",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

export const Route = createFileRoute("/api/sas-document/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const viewer = await getAuthorizedUser(request.headers);
        if (!viewer) return new Response("Non autorisé", { status: 401 });
        if (!/^[0-9a-f-]{36}$/i.test(params.id))
          return new Response("Introuvable", { status: 404 });
        const db = await getDb();
        const [row] = await db
          .select({ fileName: sasDocuments.fileName, fileData: sasDocuments.fileData })
          .from(sasDocuments)
          .where(and(eq(sasDocuments.id, params.id), isNull(sasDocuments.deletedAt)));
        if (!row) return new Response("Introuvable", { status: 404 });
        const safeName = row.fileName.replace(/[^\p{L}\p{N} ._-]/gu, "_");
        const type =
          TYPES[row.fileName.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
        const inline = type === "application/pdf" || type.startsWith("image/");
        return new Response(new Uint8Array(row.fileData), {
          headers: {
            "content-type": type,
            "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(safeName)}`,
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
          },
        });
      },
    },
  },
});
