import { and, eq, isNull, ne } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { isCvFile } from "../lib/candidate-types";
import type { GmailSyncSummary } from "../lib/settings-schema";
import { getDb } from "./db/client";
import { campaigns, candidates } from "./db/schema";
import { logEvent } from "./events";
import { ingestCv } from "./ingest";
import { getGmailCredentials, getStoredSettings, patchSection } from "./settings";

// Import des CV depuis Gmail par IMAP (imap.gmail.com, TLS) avec un mot de passe d'application.
// Chaque campagne ouverte est reliée à un libellé ; les CV joints (PDF, Word, LibreOffice) des mails de ce libellé
// deviennent des CV « à relire ». Le libellé « Importé dans Hackathon Oreegami » est ajouté ensuite, et la
// référence du mail empêche tout doublon même si ce libellé est retiré.

const MAX_MESSAGE_BYTES = 30 * 1024 * 1024;

function client(address: string, password: string) {
  return new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: address, pass: password },
    logger: false,
    socketTimeout: 60_000,
  });
}

function friendlyError(error: unknown) {
  const e = error as { authenticationFailed?: boolean; code?: string; responseText?: string };
  if (
    e.authenticationFailed ||
    /AUTHENTICATIONFAILED|Invalid credentials/i.test(e.responseText ?? "")
  ) {
    return "Adresse ou mot de passe d'application refusé par Google.";
  }
  if (e.code === "ENOTFOUND" || e.code === "ECONNREFUSED" || e.code === "ETIMEDOUT") {
    return "Gmail ne répond pas. Vérifiez la connexion internet.";
  }
  return "La connexion à Gmail a échoué.";
}

// Libellés créés par l'utilisateur (on écarte la boîte de réception et les dossiers système).
function userLabels(list: { path: string; flags: Set<string> }[]) {
  return list
    .filter(
      (m) => m.path !== "INBOX" && !m.path.startsWith("[Gmail]") && !m.flags.has("\\Noselect"),
    )
    .map((m) => m.path)
    .sort((a, b) => a.localeCompare(b, "fr"));
}

export async function testGmailConnection() {
  const creds = await getGmailCredentials();
  let result: { ok: boolean; message: string; labels: string[] };
  if (!creds) {
    result = { ok: false, message: "Adresse ou mot de passe d'application manquant.", labels: [] };
  } else {
    const imap = client(creds.address, creds.password);
    try {
      await imap.connect();
      const labels = userLabels(await imap.list());
      result = {
        ok: true,
        message: `Connexion réussie : ${labels.length} libellé(s) trouvé(s).`,
        labels,
      };
    } catch (error) {
      result = { ok: false, message: friendlyError(error), labels: [] };
    } finally {
      await imap.logout().catch(() => {});
    }
  }
  await patchSection("gmail", {
    lastTest: { at: new Date().toISOString(), ok: result.ok, message: result.message },
    labels: result.labels,
  });
  return result;
}

export type MailboxLabels = {
  configured: boolean;
  labels: string[];
  // Message affiché si la boîte n'a pas répondu (la dernière liste connue est alors renvoyée).
  warning: string | null;
};

// Libellés de la boîte relevés à la demande (choix du libellé d'une campagne), sans le libellé
// « Importé dans Hackathon Oreegami ». La liste enregistrée dans les Paramètres est tenue à jour au passage.
export async function listMailboxLabels(): Promise<MailboxLabels> {
  const creds = await getGmailCredentials();
  if (!creds) return { configured: false, labels: [], warning: null };
  const keep = (labels: string[]) => labels.filter((l) => l !== creds.importedLabel);
  const cached = (await getStoredSettings()).gmail.labels;
  const imap = client(creds.address, creds.password);
  try {
    await imap.connect();
    const labels = userLabels(await imap.list());
    if (labels.join("\n") !== cached.join("\n")) await patchSection("gmail", { labels });
    return { configured: true, labels: keep(labels), warning: null };
  } catch (error) {
    return {
      configured: true,
      labels: keep(cached),
      warning: `${friendlyError(error)} Dernière liste connue affichée.`,
    };
  } finally {
    await imap.logout().catch(() => {});
  }
}

const globalForGmail = globalThis as unknown as {
  __oreegamiGmailRunning?: boolean;
  __oreegamiGmailTimer?: ReturnType<typeof setInterval>;
};

export async function syncGmail(actorId: string | null): Promise<GmailSyncSummary> {
  if (globalForGmail.__oreegamiGmailRunning) throw new Error("Un import Gmail est déjà en cours.");
  globalForGmail.__oreegamiGmailRunning = true;
  const counts = { imported: 0, skipped: 0, errors: 0 };
  let ok = true;
  let message = "";
  try {
    const creds = await getGmailCredentials();
    if (!creds) throw new Error("Boîte Gmail non configurée (Paramètres › Boîte Gmail).");
    const db = await getDb();
    const targets = await db
      .select({ id: campaigns.id, label: campaigns.gmailLabel })
      .from(campaigns)
      .where(
        and(
          ne(campaigns.status, "Clôturée"),
          ne(campaigns.gmailLabel, ""),
          isNull(campaigns.deletedAt),
        ),
      );
    if (targets.length === 0) {
      message = "Aucune campagne ouverte n'est reliée à un libellé Gmail.";
    } else {
      const imap = client(creds.address, creds.password);
      try {
        await imap.connect();
        const existing = new Set(userLabels(await imap.list()));
        for (const target of targets) {
          if (!existing.has(target.label)) {
            counts.errors++;
            continue;
          }
          await importLabel(imap, target, creds.importedLabel, actorId, counts);
        }
      } finally {
        await imap.logout().catch(() => {});
      }
      message = `${counts.imported} CV importé(s), ${counts.skipped} mail(s) ignoré(s)${counts.errors ? `, ${counts.errors} erreur(s)` : ""}.`;
    }
  } catch (error) {
    ok = false;
    message =
      error instanceof Error && !("responseText" in error) ? error.message : friendlyError(error);
  } finally {
    globalForGmail.__oreegamiGmailRunning = false;
  }
  const summary: GmailSyncSummary = { at: new Date().toISOString(), ok, ...counts, message };
  await patchSection("gmail", { lastSync: summary });
  // Un import automatique sans résultat n'encombre pas l'historique.
  if (actorId || counts.imported > 0 || counts.errors > 0 || !ok) {
    await logEvent(await getDb(), {
      type: "import_gmail",
      actorId,
      details: { imported: counts.imported, skipped: counts.skipped, errors: counts.errors },
    });
  }
  return summary;
}

async function importLabel(
  imap: ImapFlow,
  target: { id: string; label: string },
  importedLabel: string,
  actorId: string | null,
  counts: { imported: number; skipped: number; errors: number },
) {
  const db = await getDb();
  const lock = await imap.getMailboxLock(target.label);
  try {
    // 1er passage : uniquement les en-têtes, pour écarter les mails déjà importés.
    const pending: number[] = [];
    for await (const msg of imap.fetch("1:*", { uid: true, labels: true, size: true })) {
      if (importedLabel && msg.labels?.has(importedLabel)) continue;
      if ((msg.size ?? 0) > MAX_MESSAGE_BYTES) {
        counts.skipped++;
        continue;
      }
      pending.push(msg.uid);
    }

    for (const uid of pending) {
      const msg = await imap.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!msg || !msg.source) continue;
      const parsed = await simpleParser(msg.source);
      const messageId = parsed.messageId ?? `uid-${uid}`;
      const pdfs = parsed.attachments.filter((a) => isCvFile(a.filename ?? "", a.contentType));
      if (pdfs.length === 0) {
        counts.skipped++;
        continue;
      }
      let handled = true;
      for (const [index, attachment] of pdfs.entries()) {
        const sourceRef = `${messageId}#${index}#${attachment.filename ?? "cv.pdf"}`;
        const [already] = await db
          .select({ id: candidates.id })
          .from(candidates)
          .where(and(eq(candidates.campaignId, target.id), eq(candidates.sourceRef, sourceRef)));
        if (already) continue;
        try {
          const result = await ingestCv({
            campaignId: target.id,
            fileName: attachment.filename ?? `cv-${uid}-${index + 1}.pdf`,
            bytes: new Uint8Array(attachment.content),
            source: "Gmail",
            actorId,
            sourceRef,
          });
          if (result.ok) counts.imported++;
          else counts.errors++;
        } catch (error) {
          console.error("Import Gmail : pièce jointe non importée", error);
          counts.errors++;
          handled = false;
        }
      }
      if (handled && importedLabel) {
        await imap.messageFlagsAdd(String(uid), [importedLabel], { uid: true, useLabels: true });
      }
    }
  } finally {
    lock.release();
  }
}

// Import automatique selon la fréquence choisie dans les Paramètres. Démarré une seule fois
// par processus ; vérifie chaque minute si un import est dû.
export function ensureGmailScheduler() {
  if (globalForGmail.__oreegamiGmailTimer) return;
  globalForGmail.__oreegamiGmailTimer = setInterval(() => {
    void (async () => {
      try {
        const s = await getStoredSettings();
        if (s.gmail.frequency === "manuel" || !s.gmail.lastTest?.ok) return;
        const every = Number(s.gmail.frequency) * 60_000;
        const last = s.gmail.lastSync ? Date.parse(s.gmail.lastSync.at) : 0;
        if (Date.now() - last < every || globalForGmail.__oreegamiGmailRunning) return;
        await syncGmail(null);
      } catch (error) {
        console.error("Import Gmail automatique", error);
      }
    })();
  }, 60_000);
}
