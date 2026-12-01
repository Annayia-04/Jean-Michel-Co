import type { EventDetails, EventType } from "../lib/pipeline";
import type { Db } from "./db/client";
import { events } from "./db/schema";

export type EventInput = {
  type: EventType;
  actorId?: string | null;
  campaignId?: string | null;
  candidateId?: string | null;
  details?: EventDetails;
};

// Ajoute une ligne à l'historique. Un échec d'écriture est signalé dans les journaux du serveur
// mais n'annule jamais l'action de l'utilisateur, déjà effectuée.
export async function logEvent(db: Db, event: EventInput) {
  try {
    await db.insert(events).values({
      type: event.type,
      actorId: event.actorId ?? null,
      campaignId: event.campaignId ?? null,
      candidateId: event.candidateId ?? null,
      details: event.details ?? {},
    });
  } catch (error) {
    console.error("Historique : événement non enregistré", event.type, error);
  }
}
