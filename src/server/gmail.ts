import { exigerGmail, GMAIL_ACTIF } from "../lib/fonctions-coupees";
import { and, eq, isNull, ne } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { isCvFile } from "../lib/candidate-types";
import { guessDocType, type DocType } from "../lib/sas";
import type { GmailSyncSummary } from "../lib/settings-schema";
import { getDb } from "./db/client";
import { campaigns, candidates, mailSuggestions } from "./db/schema";
import { readCv } from "./documents";
import { logEvent } from "./events";
import { getGmailCredentials, getStoredSettings, patchSection } from "./settings";

// Relève de la boîte Gmail par IMAP (imap.gmail.com, TLS) avec un mot de passe d'application.
// Les pièces jointes des libellés de campagne (CV) et de la boîte de réception récente (autres
// documents) deviennent des suggestions « proposées » : rien n'entre dans l'outil sans validation
// (src/server/mail-suggestions.ts). La référence du mail empêche toute suggestion en double.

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
  exigerGmail();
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
  exigerGmail();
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
  exigerGmail();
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
    // Relève : libellés des campagnes (CV) et boîte de réception récente (autres documents).
    // Rien n'est importé : chaque pièce jointe devient une suggestion à valider.
    const imap = client(creds.address, creds.password);
    try {
      await imap.connect();
      const existing = new Set(userLabels(await imap.list()));
      for (const target of targets) {
        if (!existing.has(target.label)) {
          counts.errors++;
          continue;
        }
        await collectMailbox(imap, { mailbox: target.label, campaignId: target.id }, counts);
      }
      const since = new Date(Date.now() - INBOX_DAYS * 86_400_000);
      await collectMailbox(imap, { mailbox: "INBOX", campaignId: null, since }, counts);
    } finally {
      await imap.logout().catch(() => {});
    }
    message = `${counts.imported} pièce(s) jointe(s) proposée(s) à l'import${counts.skipped ? `, ${counts.skipped} mail(s) trop lourd(s) ignoré(s)` : ""}${counts.errors ? `, ${counts.errors} erreur(s)` : ""}.`;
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

// Pièces jointes acceptées : celles des CV (PDF, Word, LibreOffice) et les photos (lues par OCR).
function isSuggestedFile(name: string, type: string) {
  return isCvFile(name, type) || /\.(png|jpe?g)$/i.test(name) || /^image\/(png|jpeg)$/i.test(type);
}

const INBOX_DAYS = 14;

// Relève d'un dossier : chaque pièce jointe devient une suggestion « proposée » (jamais un import
// direct). L'anti-doublon repose sur la référence du mail et de la pièce jointe.
async function collectMailbox(
  imap: ImapFlow,
  target: { mailbox: string; campaignId: string | null; since?: Date },
  counts: { imported: number; skipped: number; errors: number },
) {
  const db = await getDb();
  const lock = await imap.getMailboxLock(target.mailbox);
  try {
    const uids = target.since
      ? (await imap.search({ since: target.since }, { uid: true })) || []
      : null;
    const range = uids ? (uids.length ? uids.join(",") : null) : "1:*";
    if (!range) return;
    const candidatesUids: number[] = [];
    for await (const msg of imap.fetch(range, { uid: true, size: true }, { uid: true })) {
      if ((msg.size ?? 0) > MAX_MESSAGE_BYTES) {
        counts.skipped++;
        continue;
      }
      candidatesUids.push(msg.uid);
    }
    for (const uid of candidatesUids) {
      const msg = await imap.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!msg || !msg.source) continue;
      const parsed = await simpleParser(msg.source);
      const messageId = parsed.messageId ?? `${target.mailbox}-uid-${uid}`;
      const files = parsed.attachments.filter((a) =>
        isSuggestedFile(a.filename ?? "", a.contentType),
      );
      if (files.length === 0) continue;
      for (const [index, attachment] of files.entries()) {
        const fileName = attachment.filename ?? `piece-jointe-${uid}-${index + 1}`;
        const sourceRef = `${messageId}#${index}#${fileName}`;
        const [already] = await db
          .select({ id: mailSuggestions.id })
          .from(mailSuggestions)
          .where(eq(mailSuggestions.sourceRef, sourceRef));
        if (already) continue;
        // Ancien import automatique : CV déjà entré dans une campagne, rien à proposer.
        if (target.campaignId) {
          const [ingested] = await db
            .select({ id: candidates.id })
            .from(candidates)
            .where(
              and(
                eq(candidates.campaignId, target.campaignId),
                eq(candidates.sourceRef, sourceRef),
              ),
            );
          if (ingested) continue;
        }
        const bytes = new Uint8Array(attachment.content);
        // Type deviné sans OCR (rapide) : nom du fichier et texte s'il est lisible directement.
        let docType: DocType = target.campaignId ? "cv" : guessDocType(fileName, "");
        if (!target.campaignId) {
          try {
            const read = await readCv(bytes);
            docType = guessDocType(fileName, read.text);
          } catch {
            // Photo ou format illisible sans OCR : type deviné d'après le nom.
          }
        }
        try {
          await db.insert(mailSuggestions).values({
            sourceRef,
            campaignId: target.campaignId,
            fromAddress: parsed.from?.text ?? "",
            subject: parsed.subject ?? "",
            receivedAt: parsed.date ?? null,
            fileName,
            fileData: bytes,
            docType,
          });
          counts.imported++;
        } catch (error) {
          console.error("Relève Gmail : pièce jointe non proposée", error);
          counts.errors++;
        }
      }
    }
  } finally {
    lock.release();
  }
}

// Import automatique selon la fréquence choisie dans les Paramètres. Démarré une seule fois
// par processus ; vérifie chaque minute si un import est dû.
export function ensureGmailScheduler() {
  if (!GMAIL_ACTIF || globalForGmail.__oreegamiGmailTimer) return;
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
