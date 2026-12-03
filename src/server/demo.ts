import { verifierProfilFictif } from "./garde-environnement";
import { exigerRh } from "../lib/fonctions-coupees";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { candidateCode } from "../lib/candidate-types";
import type { CandidateStage } from "../lib/pipeline";
import { DEFAULT_SCORE_AXES } from "../lib/scoring";
import { analyzeCandidateById } from "./candidate-analysis";
import { getDb } from "./db/client";
import { campaigns, candidates, criteria, events } from "./db/schema";
import { logEvent } from "./events";
import { ingestCv } from "./ingest";
import { getStoredSettings } from "./settings";

// Réinitialisation des données de démonstration (base de développement uniquement) :
// campagnes, CV et historique sont remplacés par les 10 CV du corpus fictif (corpus-fictif/cv,
// liste lue dans corpus-fictif/verite-terrain.json). Jamais de vrais CV ici.

type ManifestEntry = {
  file: string;
  campaign: "A";
  analyze: boolean;
  stage?: CandidateStage;
  notes?: { kind: "commentaire" | "note_entretien"; text: string }[];
};

function isoDaysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

const DEMO_CAMPAIGNS = {
  A: {
    id: "assistant-commercial",
    title: "Assistant(e) commercial(e) et administratif(ve)",
    team: "Accueil et administration des ventes",
    location: "Vendargues",
    gmailLabel: "Recrutement/Assistant-commercial",
    shortlistSize: 5,
    openedAt: isoDaysAgo(12),
    scoreAxes: DEFAULT_SCORE_AXES,
  },
} as const;

async function readManifest(root: string): Promise<ManifestEntry[]> {
  const verite = JSON.parse(await readFile(join(root, "verite-terrain.json"), "utf8")) as {
    documents: { fichier: string; type: string }[];
  };
  return verite.documents
    .filter((d) => d.type === "cv")
    .map((d) => ({ file: d.fichier, campaign: "A", analyze: true }));
}

// Exécute les tâches par petits groupes (l'IA répond en 15 à 20 secondes par CV).
async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(run));
  }
}

export async function runDemoReset(actorId: string) {
  verifierProfilFictif();
  // Elle importe des CV dans l'espace RH, coupé dans cette version.
  exigerRh();
  const dir = join(process.cwd(), "corpus-fictif");
  const manifest = await readManifest(dir);

  const db = await getDb();
  await db.delete(events);
  await db.delete(campaigns); // supprime aussi critères et CV (cascade)

  const defaults = (await getStoredSettings()).criteres.items;
  for (const c of Object.values(DEMO_CAMPAIGNS)) {
    await db.insert(campaigns).values({ ...c, status: "Ouverte" });
    if (defaults.length > 0) {
      await db
        .insert(criteria)
        .values(defaults.map((d, position) => ({ ...d, campaignId: c.id, position })));
    }
    await logEvent(db, {
      type: "campagne_creee",
      actorId,
      campaignId: c.id,
      details: { campaignTitle: `${c.title} (${c.location})` },
    });
  }

  const imported: { entry: ManifestEntry; id: string }[] = [];
  for (const entry of manifest) {
    const bytes = new Uint8Array(await readFile(join(dir, entry.file)));
    const result = await ingestCv({
      campaignId: DEMO_CAMPAIGNS[entry.campaign].id,
      fileName: entry.file.split("/").pop() ?? entry.file,
      bytes,
      source: "Dépôt PDF",
      actorId,
    });
    if (result.ok && result.candidateId) imported.push({ entry, id: result.candidateId });
  }

  let analyzed = 0;
  let failed = 0;
  await inBatches(
    imported.filter((i) => i.entry.analyze),
    3,
    async ({ id }) => {
      try {
        await analyzeCandidateById(id, actorId);
        analyzed++;
      } catch (error) {
        console.error("Démo : analyse impossible", error);
        failed++;
      }
    },
  );

  // Étapes et notes d'exemple, pour que le suivi et l'historique ne soient pas vides.
  for (const { entry, id } of imported) {
    const [row] = await db
      .select({ seq: candidates.seq, campaignId: candidates.campaignId, stage: candidates.stage })
      .from(candidates)
      .where(eq(candidates.id, id));
    if (!row) continue;
    const code = candidateCode(row.seq);
    if (entry.stage && row.stage) {
      await db.update(candidates).set({ stage: entry.stage }).where(eq(candidates.id, id));
      await logEvent(db, {
        type: "etape",
        actorId,
        campaignId: row.campaignId,
        candidateId: id,
        details: { code, from: row.stage, to: entry.stage },
      });
    }
    for (const note of entry.notes ?? []) {
      await logEvent(db, {
        type: note.kind,
        actorId,
        campaignId: row.campaignId,
        candidateId: id,
        details: { code, text: note.text },
      });
    }
  }

  await logEvent(db, { type: "demo_reinitialisee", actorId });
  return {
    message: `Démo prête : ${imported.length} CV importés, ${analyzed} analysés${failed ? `, ${failed} analyse(s) en échec (réessayez depuis la relecture)` : ""}.`,
  };
}
