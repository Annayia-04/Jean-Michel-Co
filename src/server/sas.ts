import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  findLeaks,
  normalize,
  pseudonymize,
  restore,
  type Kind,
  type PseudonymizeOptions,
  type Table,
} from "../lib/pseudonymize";
import {
  DOC_TYPES,
  KIND_ORDER,
  buildClaudeMessage,
  guessDocType,
  type DocType,
  type SasGroup,
  type SasPreview,
} from "../lib/sas";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { campaigns, criteria, sasAnswers, sasDocuments, user } from "./db/schema";
import { generateText } from "./llm";
import { purgeExpired } from "./purge";
import { loadTable, updateTable } from "./correspondance";
import { dataDir } from "./data-dir";
import { UnsupportedFormatError } from "./documents";
import { readDocument } from "./ocr";

// Sas : le document d'origine n'est jamais écrit sur le disque. Son texte reste en mémoire le
// temps de la relecture (2 heures au plus), puis il est oublié dès la validation. Seuls la table
// de correspondance (chiffrée) et la version étiquetée validée sont enregistrées.

type Pending = {
  bytes: Uint8Array; // fichier d'origine, gardé en mémoire pour « Stocker seulement »
  text: string;
  author: string;
  fileName: string;
  docType: DocType;
  createdAt: number;
  ocr: boolean;
  truncated: boolean;
  duplicate: { count: number; lastAt: string } | null;
};

const TTL_MS = 2 * 3_600_000;
const g = globalThis as unknown as { __oreegamiSas?: Map<string, Pending> };
const pending = (g.__oreegamiSas ??= new Map());

function sweep() {
  const now = Date.now();
  for (const [id, p] of pending) if (now - p.createdAt > TTL_MS) pending.delete(id);
}

function get(id: string) {
  sweep();
  const p = pending.get(id);
  if (!p) throw new Error("Document expiré ou déjà validé : déposez-le à nouveau.");
  return p;
}

export type ReviewChoices = {
  keep: string[];
  manual: { kind: Kind; value: string }[];
  docType?: DocType | undefined;
};

function options(p: Pending, choices: ReviewChoices): PseudonymizeOptions {
  return { fileName: p.fileName, metaAuthor: p.author, keep: choices.keep, manual: choices.manual };
}

// Mots qui ressemblent à un nom propre (majuscule) sans avoir été étiquetés : c'est là que se
// cachent les oublis. La relecture les montre pour un contrôle d'un coup d'œil.
const COMMON = new Set(
  (
    "article articles annexe page paraphes madame monsieur président présidente directeur directrice gérant gérante " +
    "salarié salariée salariés employeur employeuse société client cliente assuré assureur courtier contrat avenant " +
    "devis facture total montant date fait lu approuvé bon accord désignation qté conditions prime franchise " +
    "lundi mardi mercredi jeudi vendredi samedi dimanche janvier février mars avril mai juin juillet août septembre " +
    "octobre novembre décembre code convention urssaf idcc tva ht ttc rcs siret siren iban cdi cdd bts bac pack office " +
    "excel word crm adv bat led pdf france français française europe euros entre et ci-après"
  )
    .split(" ")
    .map(normalize),
);

export function suspectWords(labeled: string, keep: string[]) {
  const kept = new Set(keep.map(normalize));
  const lower = new Set((labeled.match(/\p{Ll}[\p{L}'’-]+/gu) ?? []).map(normalize));
  const found = new Map<string, number>();
  for (const m of labeled.matchAll(/(?<![\p{L}[_])\p{Lu}[\p{L}'’-]{2,}(?:[ \t]+\p{Lu}[\p{L}'’-]{2,})*/gu)) {
    const word = m[0];
    const at = m.index ?? 0;
    const before = labeled.slice(Math.max(0, at - 3), at);
    const lineStart = labeled.lastIndexOf("\n", at) + 1;
    const lineEnd = labeled.indexOf("\n", at);
    const line = labeled.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim();
    // Début de phrase, de ligne, de puce ou d'élément de liste : une majuscule normale.
    if (/(^|[.!?:»"(|•–-]\s*|\n\s*)$/.test(before) && !word.includes(" ")) continue;
    // Titres : « Article 9 - Confidentialité », ou longue ligne entièrement en majuscules (un nom
    // d'entreprise en majuscules, plus court, reste signalé).
    const isTitle = line === line.toUpperCase() && line.split(/\s+/).length >= 4;
    if (/^(?:article|titre|chapitre|annexe)\s+\d+/i.test(line) || isTitle) continue;
    const key = normalize(word);
    if (kept.has(key) || COMMON.has(key) || lower.has(key)) continue;
    if (key.split(" ").every((w) => COMMON.has(w) || lower.has(w))) continue;
    found.set(word, (found.get(word) ?? 0) + 1);
  }
  return [...found.keys()].slice(0, 30);
}

function buildPreview(id: string, p: Pending, table: Table, choices: ReviewChoices): SasPreview {
  const res = pseudonymize(p.text, table, options(p, choices));
  // Longueur de l'extrait de part et d'autre du jeton : assez pour lire la phrase, assez court
  // pour que six extraits tiennent dans la zone de preuve.
  const CONTEXTE = 90;
  const MAX_OCCURRENCES = 8;
  const extrait = (start: number, end: number) => {
    const avant = p.text.slice(Math.max(0, start - CONTEXTE), start);
    const apres = p.text.slice(end, Math.min(p.text.length, end + CONTEXTE));
    return `${start > CONTEXTE ? "… " : ""}${avant}${p.text.slice(start, end)}${apres}${
      end + CONTEXTE < p.text.length ? " …" : ""
    }`.replace(/\s+/g, " ");
  };
  const byLabel = new Map<string, SasGroup>();
  for (const r of res.replacements) {
    const base = r.label.replace(/_NOM$/, "");
    const group =
      byLabel.get(base) ??
      { label: base, kind: r.kind, originals: [], count: 0, occurrences: [] };
    group.count++;
    const shown = r.original.replace(/\s+/g, " ").trim();
    if (!group.originals.some((o) => normalize(o) === normalize(shown))) group.originals.push(shown);
    if (group.occurrences.length < MAX_OCCURRENCES) {
      group.occurrences.push({
        start: r.start,
        end: r.end,
        excerpt: extrait(r.start, r.end),
        token: shown,
      });
    }
    byLabel.set(base, group);
  }
  const groups = [...byLabel.values()].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.count - a.count,
  );
  return {
    id,
    fileName: p.fileName,
    docType: choices.docType ?? p.docType,
    author: p.author,
    labeledText: res.text,
    groups,
    suspects: suspectWords(res.text, choices.keep),
    leaks: res.leaks,
    ocr: p.ocr,
    truncated: p.truncated,
    duplicate: p.duplicate,
  };
}

// Document du même nom déjà enregistré (hors corbeille) : nombre et date du plus récent.
async function findSameName(fileName: string) {
  const db = await getDb();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int`, lastAt: sql<string | null>`max(${sasDocuments.createdAt})::text` })
    .from(sasDocuments)
    .where(and(eq(sasDocuments.fileName, fileName), isNull(sasDocuments.deletedAt)));
  return row && row.count > 0 && row.lastAt ? { count: row.count, lastAt: new Date(row.lastAt).toISOString() } : null;
}

export async function receiveDocument(fileName: string, bytes: Uint8Array) {
  let doc: Awaited<ReturnType<typeof readDocument>>;
  try {
    doc = await readDocument(bytes);
  } catch (error) {
    if (error instanceof UnsupportedFormatError) {
      throw new Error("Format non pris en charge : PDF, Word (.docx, .doc), LibreOffice (.odt) ou photo (JPEG, PNG).");
    }
    console.error("Sas : lecture impossible", error);
    throw new Error("Fichier illisible ou protégé par un mot de passe.");
  }
  if (!doc.readable) {
    throw new Error(
      "Aucun texte lisible dans ce fichier, même par reconnaissance de caractères : scan trop flou ou page blanche ?",
    );
  }
  const id = randomUUID();
  const p: Pending = {
    bytes,
    text: doc.text,
    author: doc.author,
    fileName,
    docType: guessDocType(fileName, doc.text),
    createdAt: Date.now(),
    ocr: doc.ocr,
    truncated: doc.truncated ?? false,
    duplicate: await findSameName(fileName),
  };
  sweep();
  pending.set(id, p);
  // Aperçu sur une copie de la table : rien n'est enregistré avant la validation.
  return buildPreview(id, p, structuredClone(await loadTable()), { keep: [], manual: [] });
}

export async function previewDocument(id: string, choices: ReviewChoices) {
  return buildPreview(id, get(id), structuredClone(await loadTable()), choices);
}

const VALIDATED = () => join(dataDir(), "valides");

// Commun à « Valider » et « Stocker seulement » : la relecture est appliquée à la table (contrôle de
// fuite, lecture-modification-écriture sous verrou), puis le fichier d'origine et sa version
// étiquetée sont enregistrés dans « Documents ». Le texte d'origine est ensuite oublié.
async function saveReviewed(id: string, choices: ReviewChoices, userId: string) {
  const p = get(id);
  const preview = await updateTable((table) => {
    const result = buildPreview(id, p, table, choices);
    if (result.leaks.length) {
      throw new Error(`Données encore visibles : ${result.leaks.join(", ")}. Masquez-les avant de valider.`);
    }
    return result;
  });
  const db = await getDb();
  const [row] = await db
    .insert(sasDocuments)
    .values({
      fileName: p.fileName,
      fileData: p.bytes,
      docType: preview.docType,
      labeledText: preview.labeledText,
      createdBy: userId,
    })
    .returning({ id: sasDocuments.id });
  pending.delete(id);
  return { preview, storedId: row?.id ?? "" };
}

// Validation : document enregistré automatiquement dans « Documents », et sa version étiquetée
// déposée dans le dossier « valides » (lu par le connecteur Claude Desktop).
export async function validateDocument(id: string, choices: ReviewChoices, userId: string) {
  const { preview, storedId } = await saveReviewed(id, choices, userId);

  // Ni l'identifiant ni le titre ne reprennent le nom du fichier : il contient souvent un nom de
  // personne (« CV_Lea_Fontanel.pdf ») et ce dossier est lu par le connecteur Claude Desktop.
  const now = new Date();
  const fileId = `${now.toISOString().slice(0, 10)}-${preview.docType}-${id.slice(0, 8)}`;
  const dir = VALIDATED();
  await mkdir(dir, { recursive: true });
  const record = {
    version: 1,
    id: fileId,
    titre: `${DOC_TYPES[preview.docType]} validé le ${now.toLocaleDateString("fr-FR")} à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`,
    type: preview.docType,
    texteEtiquete: preview.labeledText,
    etiquettes: [...new Set(preview.labeledText.match(/(?<=\[)[A-Z_]+_\d+(?:_NOM)?(?=\])/g) ?? [])],
    valideLe: now.toISOString(),
  };
  const target = join(dir, `${fileId}.json`);
  await writeFile(`${target}.tmp`, JSON.stringify(record, null, 2), "utf8");
  await rename(`${target}.tmp`, target);
  return { ...preview, validatedId: fileId, storedId };
}

export function forgetDocument(id: string) {
  pending.delete(id);
}

// « Stocker seulement » : la relecture est validée (table mise à jour, contrôle de fuite), puis le
// fichier d'origine et sa version étiquetée sont enregistrés dans la base locale. Rien ne part vers l'IA.
export async function storeDocument(id: string, choices: ReviewChoices, userId: string) {
  const { preview, storedId } = await saveReviewed(id, choices, userId);
  return { ...preview, storedId };
}

const isDocType = (t: string): t is DocType => t in DOC_TYPES;

export async function listStoredDocuments() {
  await purgeExpired();
  const db = await getDb();
  const rows = await db
    .select({
      id: sasDocuments.id,
      fileName: sasDocuments.fileName,
      docType: sasDocuments.docType,
      createdAt: sasDocuments.createdAt,
      author: user.name,
      answers: sql<number>`(select count(*)::int from ${sasAnswers} where ${sasAnswers.documentId} = ${sasDocuments.id})`,
    })
    .from(sasDocuments)
    .leftJoin(user, eq(user.id, sasDocuments.createdBy))
    .where(isNull(sasDocuments.deletedAt))
    .orderBy(desc(sasDocuments.createdAt))
    .limit(200);
  return rows.map((r) => ({
    ...r,
    docType: isDocType(r.docType) ? r.docType : ("autre" as DocType),
    createdAt: r.createdAt.toISOString(),
  }));
}

// Version étiquetée d'un document stocké, pour une nouvelle demande à l'IA sans nouveau dépôt.
export async function storedForAi(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({ labeledText: sasDocuments.labeledText, docType: sasDocuments.docType, fileName: sasDocuments.fileName })
    .from(sasDocuments)
    .where(and(eq(sasDocuments.id, id), isNull(sasDocuments.deletedAt)));
  if (!row) throw new Error("Document introuvable (ou dans la corbeille).");
  return { ...row, docType: isDocType(row.docType) ? row.docType : ("autre" as DocType) };
}

/**
 * Lecture d'un document rangé : son texte et sa fiche, pour l'ouvrir depuis la liste.
 *
 * Le texte enregistré au dépôt (pseudonymisé) suffit à relire. À défaut — documents déposés
 * avant que ce texte ne soit conservé — on relit le fichier d'origine ; l'OCR peut alors prendre
 * quelques secondes sur un scan.
 */
export async function storedForReading(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({
      fileName: sasDocuments.fileName,
      docType: sasDocuments.docType,
      createdAt: sasDocuments.createdAt,
      labeledText: sasDocuments.labeledText,
      fileData: sasDocuments.fileData,
    })
    .from(sasDocuments)
    .where(and(eq(sasDocuments.id, id), isNull(sasDocuments.deletedAt)));
  if (!row) throw new Error("Document introuvable (ou dans la corbeille).");

  let texte = row.labeledText?.trim() ?? "";
  let origine = "enregistré au dépôt";
  if (texte.length < 40 && row.fileData) {
    const { readDocument } = await import("./ocr");
    const lecture = await readDocument(new Uint8Array(row.fileData));
    texte = lecture.text.trim();
    origine = lecture.ocr ? "relu par reconnaissance de caractères" : "relu dans le fichier";
  }

  return {
    id,
    fileName: row.fileName,
    docType: isDocType(row.docType) ? row.docType : ("autre" as DocType),
    createdAt: row.createdAt.toISOString(),
    texte,
    origine,
    octets: row.fileData?.length ?? 0,
  };
}

// CV traité selon une campagne de l'espace RH : description du poste à partir de la campagne
// (intitulé, critères actifs, axes de notation), pour construire la demande à l'IA.
export async function campaignBrief(campaignId: string) {
  const db = await getDb();
  const [c] = await db
    .select({ title: campaigns.title, team: campaigns.team, location: campaigns.location, scoreAxes: campaigns.scoreAxes })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), isNull(campaigns.deletedAt)));
  if (!c) throw new Error("Campagne introuvable.");
  const list = await db
    .select({ label: criteria.label, value: criteria.value, eliminatory: criteria.eliminatory })
    .from(criteria)
    .where(and(eq(criteria.campaignId, campaignId), eq(criteria.enabled, true)))
    .orderBy(asc(criteria.position));
  const lines = [
    `Poste : ${c.title}${c.team ? ` (${c.team})` : ""}${c.location ? `, ${c.location}` : ""}.`,
    ...(list.length ? ["Critères :", ...list.map((x) => `- ${x.label} : ${x.value}${x.eliminatory ? " (éliminatoire)" : ""}`)] : []),
    ...(c.scoreAxes.length ? ["Points à évaluer :", ...c.scoreAxes.map((a) => `- ${a.label} (${a.weight} %) : ${a.description}`)] : []),
  ];
  return { title: c.title, brief: lines.join("\n") };
}

// Ajout d'un CV stocké à une campagne de l'espace RH (il y arrive « à relire », comme un dépôt).
export async function addStoredToCampaign(documentId: string, campaignId: string, userId: string) {
  const db = await getDb();
  const [doc] = await db
    .select({ fileName: sasDocuments.fileName, fileData: sasDocuments.fileData })
    .from(sasDocuments)
    .where(and(eq(sasDocuments.id, documentId), isNull(sasDocuments.deletedAt)));
  if (!doc) throw new Error("Document introuvable.");
  const { ingestCv } = await import("./ingest");
  const r = await ingestCv({
    campaignId,
    fileName: doc.fileName,
    bytes: new Uint8Array(doc.fileData),
    source: "Dépôt PDF",
    actorId: userId,
  });
  if (!r.ok) throw new Error(r.message);
  return { candidateId: r.candidateId ?? "", message: r.message };
}

// Classement corrigé à la main (document rangé dans le mauvais dossier).
export async function moveStoredDocument(id: string, docType: DocType) {
  const db = await getDb();
  await db.update(sasDocuments).set({ docType }).where(and(eq(sasDocuments.id, id), isNull(sasDocuments.deletedAt)));
}

export async function trashStoredDocument(id: string) {
  const db = await getDb();
  await db.update(sasDocuments).set({ deletedAt: new Date() }).where(eq(sasDocuments.id, id));
}

// Nouveau document (avenant, contrat pour un autre salarié) : valeur actuelle de chaque étiquette
// présente dans la réponse, pour que l'utilisatrice la garde ou la remplace avant l'export Word.
// Ces valeurs ne vont qu'au navigateur local, jamais vers l'IA.
export async function labelValues(text: string) {
  const table = await loadTable();
  const found = [...new Set(text.match(/(?<=\[\s*)[A-Za-z_]+_\d+(?:_NOM)?(?=\s*\])/g) ?? [])];
  return found.flatMap((raw) => {
    const label = raw.toUpperCase();
    const base = label.replace(/_NOM$/, "");
    const entry = table.entries.find((e) => e.label === base);
    if (!entry) return [];
    return [{ label, kind: entry.kind, value: label.endsWith("_NOM") ? (entry.surname ?? entry.value) : entry.value }];
  });
}

// Envoi direct à l'IA (OpenAI ou modèle local) : seulement la demande et le texte étiqueté validé. Dernier contrôle avant
// l'envoi : aucune valeur connue de la table ne doit y figurer en clair. La réponse est restaurée
// sur place (les vrais noms ne reviennent que vers le navigateur local).
const SYSTEM_PROMPT = `Tu es l'assistant de Signarama Montpellier, agence de signalétique d'entreprise.
Tu reçois des documents pseudonymisés : les étiquettes entre crochets ([PERSONNE_1], [ENTREPRISE_2], [SIRET_1]…) remplacent des données confidentielles.
Reprends-les exactement telles quelles dans ta réponse, sans jamais chercher à deviner ce qu'elles cachent.
Réponds en français, de façon claire et structurée (titres, listes), sans tableau Markdown.`;

// Réponse conservée avec le document (telle qu'échangée avec l'IA, donc étiquetée).
export async function saveAnswer(documentId: string, request: string, answerLabeled: string, userId: string) {
  const db = await getDb();
  const [doc] = await db
    .select({ id: sasDocuments.id })
    .from(sasDocuments)
    .where(and(eq(sasDocuments.id, documentId), isNull(sasDocuments.deletedAt)));
  if (!doc) return;
  await db.insert(sasAnswers).values({ documentId, request, answerLabeled, createdBy: userId });
}

// Réponses déjà obtenues sur un document, avec les vrais noms remis (affichage local uniquement).
export async function listAnswers(documentId: string) {
  const db = await getDb();
  const rows = await db
    .select({
      id: sasAnswers.id,
      request: sasAnswers.request,
      answerLabeled: sasAnswers.answerLabeled,
      createdAt: sasAnswers.createdAt,
      author: user.name,
    })
    .from(sasAnswers)
    .leftJoin(user, eq(user.id, sasAnswers.createdBy))
    .where(eq(sasAnswers.documentId, documentId))
    .orderBy(asc(sasAnswers.createdAt));
  const table = await loadTable();
  return rows.map((r) => ({
    id: r.id,
    request: r.request,
    answer: restore(r.answerLabeled, table),
    createdAt: r.createdAt.toISOString(),
    author: r.author,
  }));
}

export async function askAi(labeledText: string, request: string, documentId?: string, userId?: string) {
  const table = await loadTable();
  const leaks = findLeaks(labeledText, table);
  if (leaks.length) {
    throw new Error(`Envoi bloqué : données visibles dans le texte (${leaks.join(", ")}). Revalidez le document.`);
  }
  // OpenAI (clé des Paramètres) ou modèle Mistral local, selon le réglage.
  const answer = await generateText({
    system: SYSTEM_PROMPT,
    user: buildClaudeMessage(request, labeledText),
    timeoutMs: 180_000,
    maxRetries: 1,
  });
  if (!answer) throw new Error("Réponse vide de l'IA : réessayez.");
  if (documentId && userId) await saveAnswer(documentId, request, answer, userId);
  return { answer, ...(await restoreAnswer(answer)) };
}

// Restauration de la réponse de l'IA : étiquettes reconnues remplacées, inconnues signalées.
export async function restoreAnswer(text: string) {
  const table = await loadTable();
  const restored = restore(text, table);
  const known = new Set(table.entries.map((e) => e.label));
  const labels = [...new Set(text.match(/(?<=\[\s*)[A-Za-z_]+_\d+(?=(?:_NOM)?\s*\])/g) ?? [])].map((l) =>
    l.toUpperCase(),
  );
  // Une valeur de la table présente en clair dans la réponse : l'IA l'a deviné, ou elle était déjà là.
  return {
    restored,
    replaced: labels.filter((l) => known.has(l)).length,
    unknown: labels.filter((l) => !known.has(l)),
    alreadyClear: findLeaks(text, table).length,
  };
}
