import { createFileRoute } from "@tanstack/react-router";
import { spawn } from "node:child_process";
import { and, eq, isNull } from "drizzle-orm";
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAuthorizedUser } from "@/server/auth";
import { dataDir } from "@/server/data-dir";
import { getDb } from "@/server/db/client";
import { sasDocuments } from "@/server/db/schema";
import { estPosteDeTravail } from "@/server/session-poste";

// Ouvre le fichier d'origine d'un document dans l'application que Windows lui associe
// (Acrobat, Word, la visionneuse de photos…).
//
// Pourquoi ici et pas dans la page : la fenêtre de l'application ne sait pas afficher un PDF, et
// un lien `target="_blank"` ne fait rien — WebView2 refuse d'ouvrir une seconde fenêtre. On écrit
// donc une copie de travail dans le dossier des données et on la confie au système, puis on
// répond « 204 » : la navigation n'a pas lieu, la page du document reste à l'écran.
//
// Hors application de bureau (mode hébergé), on renvoie vers le téléchargement : le navigateur
// saura quoi faire du fichier.

const VIEILLESSE_MS = 60 * 60 * 1000; // une heure : au-delà, la copie de travail est effacée

function purger(dossier: string) {
  try {
    for (const nom of readdirSync(dossier)) {
      const chemin = join(dossier, nom);
      try {
        if (Date.now() - statSync(chemin).mtimeMs > VIEILLESSE_MS) rmSync(chemin, { force: true });
      } catch {
        // Un fichier encore ouvert par Word ne se supprime pas : il partira au prochain passage.
      }
    }
  } catch {
    // Dossier absent : rien à purger.
  }
}

export const Route = createFileRoute("/api/sas-document/ouvrir/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const lecteur = await getAuthorizedUser(request.headers);
        if (!lecteur) return new Response("Non autorisé", { status: 401 });
        if (!/^[0-9a-f-]{36}$/i.test(params.id)) return new Response("Introuvable", { status: 404 });

        if (!estPosteDeTravail()) {
          return Response.redirect(new URL(`/api/sas-document/${params.id}`, request.url), 302);
        }

        const db = await getDb();
        const [row] = await db
          .select({ fileName: sasDocuments.fileName, fileData: sasDocuments.fileData })
          .from(sasDocuments)
          .where(and(eq(sasDocuments.id, params.id), isNull(sasDocuments.deletedAt)));
        if (!row) return new Response("Introuvable", { status: 404 });

        const dossier = join(dataDir(), "ouvertures");
        mkdirSync(dossier, { recursive: true });
        purger(dossier);

        const nom = row.fileName.replace(/[^\p{L}\p{N} ._-]/gu, "_");
        const chemin = join(dossier, `${params.id.slice(0, 8)}-${nom}`);
        writeFileSync(chemin, row.fileData);

        // `start` est une commande de cmd.exe ; le premier argument vide est le titre de fenêtre,
        // sans lui un chemin entre guillemets serait pris pour le titre.
        spawn("cmd.exe", ["/c", "start", "", chemin], {
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        }).unref();

        return new Response(null, { status: 204 });
      },
    },
  },
});
