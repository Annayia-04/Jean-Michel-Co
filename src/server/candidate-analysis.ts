import { exigerRh } from "../lib/fonctions-coupees";
import { and, asc, eq, isNull } from "drizzle-orm";
import {
  RESTORABLE_KINDS,
  applyManualTerms,
  findLeaks,
  maskKey,
  restoreMasking,
} from "../lib/anonymize";
import { candidateCode, type MaskedItem } from "../lib/candidate-types";
import { analyzeCv, type AnalysisOutcome } from "./analyze";
import { getDb, type Db } from "./db/client";
import { campaigns, candidates, criteria } from "./db/schema";
import { logEvent } from "./events";

async function campaignWithCriteria(db: Db, campaignId: string) {
  const [campaign] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), isNull(campaigns.deletedAt)));
  if (!campaign) throw new Error("Campagne introuvable (ou dans la corbeille).");
  const campaignCriteria = await db
    .select()
    .from(criteria)
    .where(eq(criteria.campaignId, campaignId))
    .orderBy(asc(criteria.position));
  return { campaign, campaignCriteria };
}

// Éléments transmis en clair après avoir été signalés comme masqués à tort.
function restoredKeys(items: MaskedItem[]) {
  return new Set(items.filter((i) => i.restored).map((i) => maskKey(i.original)));
}

function sameKeys(a: Set<string>, b: Set<string>) {
  return a.size === b.size && [...a].every((k) => b.has(k));
}

// Analyse d'un CV déjà anonymisé et relu : contrôle final des fuites, appel à l'IA,
// enregistrement du résultat et trace dans l'historique.
export async function analyzeCandidateById(
  id: string,
  actorId: string | null,
  extraTerms: string[] = [],
  // Éléments masqués à tort à transmettre en clair (liste complète) ; absent : rien ne change.
  restoreTerms?: string[],
) {
  exigerRh();
  const db = await getDb();
  const [row] = await db.select().from(candidates).where(eq(candidates.id, id));
  if (!row) throw new Error("CV introuvable.");
  if (row.deletedAt) throw new Error("Ce CV est dans la corbeille.");
  if (row.status === "illisible") throw new Error("Le texte de ce CV n'a pas pu être extrait.");
  const eventBase = { actorId, campaignId: row.campaignId, candidateId: row.id };

  // Couche 4 : relecture par le recruteur. Les éléments masqués à tort sont rétablis en clair,
  // puis les termes qu'il a ajoutés sont masqués.
  const restoredBefore = restoredKeys(row.maskedItems);
  const restorable = new Set(
    row.maskedItems.filter((i) => RESTORABLE_KINDS.has(i.kind)).map((i) => maskKey(i.original)),
  );
  const wanted =
    restoreTerms && new Set(restoreTerms.map(maskKey).filter((k) => restorable.has(k)));
  const base =
    wanted && !sameKeys(wanted, restoredBefore)
      ? restoreMasking(row.originalText, row.fileName, row.maskedItems, [...wanted])
      : { masked: row.maskedText, items: row.maskedItems };
  const manual = applyManualTerms(base.masked, extraTerms);
  const items = [...base.items, ...manual.items];
  const leaks = findLeaks(manual.masked, items);
  if (leaks.length > 0) {
    throw new Error(
      `Données personnelles encore visibles : ${leaks.join(", ")}. Masquez-les avant l'analyse.`,
    );
  }

  const { campaign, campaignCriteria } = await campaignWithCriteria(db, row.campaignId);

  await db
    .update(candidates)
    .set({ maskedText: manual.masked, maskedItems: items, status: "en_analyse", error: null })
    .where(eq(candidates.id, row.id));
  // Trace sans les termes eux-mêmes : seul le nombre d'éléments transmis en clair est noté.
  const restoredAfter = restoredKeys(items);
  if (!sameKeys(restoredBefore, restoredAfter)) {
    await logEvent(db, {
      ...eventBase,
      type: "masquage_corrige",
      details: { code: candidateCode(row.seq), count: restoredAfter.size },
    });
  }

  try {
    const outcome = await analyzeCv(manual.masked, campaign, campaignCriteria);
    await db
      .update(candidates)
      .set({
        status: "analyse",
        analysis: outcome.analysis,
        score: outcome.score,
        eliminated: outcome.eliminated,
        analyzedAt: new Date(),
        stage: row.stage ?? "a_traiter",
      })
      .where(eq(candidates.id, row.id));
    await logEvent(db, {
      ...eventBase,
      type: "cv_analyse",
      details: {
        code: candidateCode(row.seq),
        score: outcome.score,
        eliminated: outcome.eliminated,
      },
    });
    return { score: outcome.score };
  } catch (error) {
    console.error(error);
    // Les erreurs de l'IA arrivent déjà rédigées en français (src/server/llm.ts).
    const message = error instanceof Error && error.message ? error.message : "Erreur inconnue.";
    await db
      .update(candidates)
      .set({ status: "erreur", error: message.slice(0, 500) })
      .where(eq(candidates.id, row.id));
    await logEvent(db, {
      ...eventBase,
      type: "analyse_echec",
      details: { code: candidateCode(row.seq) },
    });
    throw new Error(`L'analyse a échoué : ${message}`);
  }
}

// Nouvelle analyse d'un CV déjà classé, après un changement de critères. Contrairement à
// analyzeCandidateById, le CV garde son statut et son analyse précédente tant que la nouvelle
// n'a pas réussi : il reste dans le classement pendant l'opération, et après un échec.
export async function reanalyzeCandidateById(id: string, actorId: string | null) {
  exigerRh();
  const db = await getDb();
  const [row] = await db.select().from(candidates).where(eq(candidates.id, id));
  if (!row) throw new Error("CV introuvable.");
  if (row.deletedAt) throw new Error("Ce CV est dans la corbeille.");
  if (row.status !== "analyse")
    throw new Error("Ce CV n'est pas analysé : traitez-le depuis la réception des CV.");
  const leaks = findLeaks(row.maskedText, row.maskedItems);
  if (leaks.length > 0) {
    throw new Error(
      `Données personnelles encore visibles : ${leaks.join(", ")}. Masquez-les depuis la relecture.`,
    );
  }
  const { campaign, campaignCriteria } = await campaignWithCriteria(db, row.campaignId);

  let outcome: AnalysisOutcome;
  try {
    outcome = await analyzeCv(row.maskedText, campaign, campaignCriteria);
  } catch (error) {
    console.error(error);
    throw new Error(
      `La réanalyse a échoué : ${error instanceof Error && error.message ? error.message : "erreur inconnue"}`,
    );
  }
  await db
    .update(candidates)
    .set({
      analysis: outcome.analysis,
      score: outcome.score,
      eliminated: outcome.eliminated,
      analyzedAt: new Date(),
    })
    .where(and(eq(candidates.id, row.id), eq(candidates.status, "analyse")));
  await logEvent(db, {
    type: "cv_analyse",
    actorId,
    campaignId: row.campaignId,
    candidateId: row.id,
    details: {
      code: candidateCode(row.seq),
      score: outcome.score,
      eliminated: outcome.eliminated,
      reanalyse: true,
    },
  });
  return { score: outcome.score };
}
