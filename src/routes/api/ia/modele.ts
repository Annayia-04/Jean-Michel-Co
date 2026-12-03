import { createFileRoute } from "@tanstack/react-router";
import { getSessionUser, mustConfigureTwoFactor } from "@/server/auth";
import { pullModel } from "@/server/ollama";
import {
  demarrerMoteur,
  dezipperMoteur,
  moteurInstalle,
  telechargerMoteur,
} from "@/server/runtime-local";
import { getAiConfig } from "@/server/settings";

// Téléchargement du modèle local, en flux d'événements.
//
// `GET /api/ia/modele` ouvre un `EventSource` (modèle des Réglages) : chaque étape d'Ollama devient un
// événement `data: {...}` (libellé, pourcentage, octets). Le navigateur affiche la barre sans
// attendre la fin du téléchargement, qui dure plusieurs minutes sur une connexion ordinaire.
// Réservé à l'administrateur, comme la page Paramètres dont ce bouton dépend.

const ENTETES = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store, no-transform",
  // Empêche la mise en tampon par un proxy éventuel.
  "x-accel-buffering": "no",
};

export const Route = createFileRoute("/api/ia/modele")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const user = await getSessionUser(request.headers);
        if (!user || user.role !== "admin" || (await mustConfigureTwoFactor(user))) {
          return new Response("Non autorisé", { status: 401 });
        }

        const config = await getAiConfig();
        // Le modèle vient du réglage enregistré, jamais de l'URL : on ne télécharge pas n'importe
        // quoi dans Ollama depuis un simple lien (lot L6 de l'audit, E3). Le paramètre `model`
        // éventuel est ignoré : la page enregistre d'abord le réglage, puis lance ce flux.
        const modele = config.ollama.model;

        const interruption = new AbortController();
        request.signal.addEventListener("abort", () => interruption.abort());

        const encodeur = new TextEncoder();
        const flux = new ReadableStream<Uint8Array>({
          async start(controller) {
            const envoyer = (donnees: unknown) => {
              controller.enqueue(encodeur.encode(`data: ${JSON.stringify(donnees)}\n\n`));
            };
            try {
              // Le moteur d'abord : sur un poste d'utilisateur, Ollama n'est pas installé, et
              // parler à 127.0.0.1:11434 sans lui donnait exactement l'échec « Ollama ne répond pas ».
              if (!moteurInstalle()) {
                envoyer({ status: "Téléchargement du moteur local", percent: 0, octets: 0 });
                const zip = await telechargerMoteur((_, avance, total, texte) =>
                  envoyer({
                    status: texte ?? "Téléchargement du moteur local",
                    percent: total > 0 ? Math.round((avance / total) * 100) : 0,
                    octets: avance,
                    total,
                    moteur: true,
                  }),
                );
                envoyer({ status: "Installation du moteur local", percent: 100, moteur: true });
                await dezipperMoteur(zip);
              }
              envoyer({ status: "Démarrage du moteur local", percent: 0, moteur: true });
              await demarrerMoteur();

              await pullModel(
                config.ollama.url,
                modele,
                (progression) => envoyer(progression),
                interruption.signal,
              );
              // Le dernier événement (« Modèle installé », done) est déjà parti de `pullModel`.
            } catch (error) {
              if (!interruption.signal.aborted) {
                envoyer({
                  status: error instanceof Error ? error.message : "Le téléchargement a échoué.",
                  percent: 0,
                  erreur: true,
                });
              }
            } finally {
              controller.close();
            }
          },
          cancel() {
            // L'onglet s'est fermé ou a quitté la page : on arrête le téléchargement côté Ollama.
            interruption.abort();
          },
        });

        return new Response(flux, { headers: ENTETES });
      },
    },
  },
});
