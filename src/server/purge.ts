import { lt, sql } from "drizzle-orm";
import { TRASH_DAYS } from "../lib/candidate-types";
import { getDb } from "./db/client";
import { assistantConversations, campaigns, candidates, events, sasDocuments } from "./db/schema";
import { getStoredSettings } from "./settings";

// Suppressions automatiques, au plus une fois par heure :
// - CV et historique au-delà de la durée de conservation (Paramètres, 24 mois par défaut) ;
//   les événements d'un CV supprimé partent avec lui ;
// - corbeille vidée au bout de TRASH_DAYS jours (les CV d'une campagne partent avec elle).
const globalForPurge = globalThis as unknown as { __oreegamiPurgedAt?: number };

// Lot L9 : vidage AUTOMATIQUE de la corbeille suspendu tant que la vue Corbeille et sa
// restauration n'ont pas été validées en recette. La corbeille se vide à la main (« Supprimer
// définitivement »). La durée de conservation (Paramètres) continue de s'appliquer.
export const VIDAGE_AUTO_CORBEILLE = false;

export async function purgeExpired() {
  const now = Date.now();
  if (globalForPurge.__oreegamiPurgedAt && now - globalForPurge.__oreegamiPurgedAt < 3_600_000)
    return;
  globalForPurge.__oreegamiPurgedAt = now;
  const db = await getDb();
  const months = (await getStoredSettings()).securite.retentionMonths;
  await db
    .delete(candidates)
    .where(lt(candidates.receivedAt, sql`now() - make_interval(months => ${months})`));
  await db
    .delete(events)
    .where(lt(events.createdAt, sql`now() - make_interval(months => ${months})`));
  if (VIDAGE_AUTO_CORBEILLE) {
    await db
      .delete(campaigns)
      .where(lt(campaigns.deletedAt, sql`now() - make_interval(days => ${TRASH_DAYS})`));
    await db
      .delete(candidates)
      .where(lt(candidates.deletedAt, sql`now() - make_interval(days => ${TRASH_DAYS})`));
  }
  // Documents stockés depuis le Sas : même durée de conservation, corbeille vidée de la même façon.
  await db
    .delete(sasDocuments)
    .where(lt(sasDocuments.createdAt, sql`now() - make_interval(months => ${months})`));
  if (VIDAGE_AUTO_CORBEILLE) {
    await db
      .delete(sasDocuments)
      .where(lt(sasDocuments.deletedAt, sql`now() - make_interval(days => ${TRASH_DAYS})`));
  }
  // Conversations de l'assistant : même durée de conservation, comptée depuis le dernier échange.
  await db
    .delete(assistantConversations)
    .where(lt(assistantConversations.updatedAt, sql`now() - make_interval(months => ${months})`));
}
