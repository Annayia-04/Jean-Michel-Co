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
import { and, asc, desc, eq, isNull, sql, isNotNull } from "drizzle-orm";
import { getDb } from "./db/client";
import { campaigns, criteria, sasAnswers, sasDocuments, user } from "./db/schema";
import {
  creerRegistre,
  empreinteTexte,
  envoyerApprouve,
  verifierDestination,
  verifierVersions,
  type Personne,
  type Registre,
} from "./approbation";
import { destinationIa, generateText } from "./llm";
import { purgeExpired } from "./purge";
import { loadTable, updateTable } from "./correspondance";
import { dataDir } from "./data-dir";
import { UnsupportedFormatError } from "./documents";
import { readDocument } from "./ocr";
import { controlerSortie, suspectWords } from "./controle-sortie";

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
// Dépôts en mémoire bornés (directive § 5.7) : au-delà, les plus anciens sont oubliés (il suffit
// de redéposer). Évite qu'une série de dépôts abandonnés remplisse la mémoire du poste.
const MAX_DEPOTS = 40;
const MAX_OCTETS_DEPOTS = 300 * 1024 * 1024;
const g = globalThis as unknown as { __oreegamiSas?: Map<string, Pending> };
const pending = (g.__oreegamiSas ??= new Map());

function sweep() {
  const now = Date.now();
  for (const [id, p] of pending) if (now - p.createdAt > TTL_MS) pending.delete(id);
}

function faireDeLaPlace(octetsEntrants: number) {
  const parAge = [...pending.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
  let octets = parAge.reduce((n, [, p]) => n + p.bytes.length, 0);
  while (
    parAge.length &&
    (parAge.length >= MAX_DEPOTS || octets + octetsEntrants > MAX_OCTETS_DEPOTS)
  ) {
    const [id, p] = parAge.shift()!;
    pending.delete(id);
    octets -= p.bytes.length;
  }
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
  // Mots à vérifier confirmés « non confidentiels » pendant la relecture. Tant qu'un mot à vérifier
  // n'est ni masqué ni confirmé, la validation est refusée (lot L1 de l'audit, E1).
  dismissed?: string[] | undefined;
};

function options(p: Pending, choices: ReviewChoices): PseudonymizeOptions {
  return { fileName: p.fileName, metaAuthor: p.author, keep: choices.keep, manual: choices.manual };
}

// Mots à vérifier : calculés par le contrôle commun de sortie (controle-sortie.ts).
export { suspectWords };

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
    const group = byLabel.get(base) ?? {
      label: base,
      kind: r.kind,
      originals: [],
      count: 0,
      occurrences: [],
    };
    group.count++;
    const shown = r.original.replace(/\s+/g, " ").trim();
    if (!group.originals.some((o) => normalize(o) === normalize(shown)))
      group.originals.push(shown);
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
    suspects: suspectWords(res.text, [...choices.keep, ...(choices.dismissed ?? [])]),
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
    .select({
      count: sql<number>`count(*)::int`,
      lastAt: sql<string | null>`max(${sasDocuments.createdAt})::text`,
    })
    .from(sasDocuments)
    .where(and(eq(sasDocuments.fileName, fileName), isNull(sasDocuments.deletedAt)));
  return row && row.count > 0 && row.lastAt
    ? { count: row.count, lastAt: new Date(row.lastAt).toISOString() }
    : null;
}

export async function receiveDocument(fileName: string, bytes: Uint8Array) {
  let doc: Awaited<ReturnType<typeof readDocument>>;
  try {
    doc = await readDocument(bytes);
  } catch (error) {
    if (error instanceof UnsupportedFormatError) {
      throw new Error(
        "Format non pris en charge : PDF, Word (.docx, .doc), LibreOffice (.odt) ou photo (JPEG, PNG).",
      );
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
  faireDeLaPlace(p.bytes.length);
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
      throw new Error(
        `Données encore visibles : ${result.leaks.join(", ")}. Masquez-les avant de valider.`,
      );
    }
    if (result.suspects.length) {
      throw new Error(
        `Mots à vérifier non traités : ${result.suspects.join(", ")}. Masquez-les, ou confirmez qu'ils ne sont pas confidentiels, avant de valider.`,
      );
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
    .select({
      labeledText: sasDocuments.labeledText,
      docType: sasDocuments.docType,
      fileName: sasDocuments.fileName,
    })
    .from(sasDocuments)
    .where(and(eq(sasDocuments.id, id), isNull(sasDocuments.deletedAt)));
  if (!row) throw new Error("Document introuvable (ou dans la corbeille).");
  return { ...row, docType: isDocType(row.docType) ? row.docType : ("autre" as DocType) };
}

// CV traité selon une campagne de l'espace RH : description du poste à partir de la campagne
// (intitulé, critères actifs, axes de notation), pour construire la demande à l'IA.
export async function campaignBrief(campaignId: string) {
  const db = await getDb();
  const [c] = await db
    .select({
      title: campaigns.title,
      team: campaigns.team,
      location: campaigns.location,
      scoreAxes: campaigns.scoreAxes,
    })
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
    ...(list.length
      ? [
          "Critères :",
          ...list.map((x) => `- ${x.label} : ${x.value}${x.eliminatory ? " (éliminatoire)" : ""}`),
        ]
      : []),
    ...(c.scoreAxes.length
      ? [
          "Points à évaluer :",
          ...c.scoreAxes.map((a) => `- ${a.label} (${a.weight} %) : ${a.description}`),
        ]
      : []),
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
  await db
    .update(sasDocuments)
    .set({ docType })
    .where(and(eq(sasDocuments.id, id), isNull(sasDocuments.deletedAt)));
}

export async function trashStoredDocument(id: string) {
  const db = await getDb();
  await db.update(sasDocuments).set({ deletedAt: new Date() }).where(eq(sasDocuments.id, id));
}

// Corbeille (lot L9) : documents mis à la corbeille, restaurables. Le nom du fichier ne sert qu'à
// l'affichage sur ce poste ; il ne part jamais vers l'IA.
export async function listTrashedDocuments() {
  const db = await getDb();
  const rows = await db
    .select({
      id: sasDocuments.id,
      fileName: sasDocuments.fileName,
      docType: sasDocuments.docType,
      deletedAt: sasDocuments.deletedAt,
    })
    .from(sasDocuments)
    .where(isNotNull(sasDocuments.deletedAt))
    .orderBy(desc(sasDocuments.deletedAt))
    .limit(500);
  return rows.map((r) => ({
    ...r,
    docType: isDocType(r.docType) ? r.docType : ("autre" as DocType),
    deletedAt: r.deletedAt?.toISOString() ?? "",
  }));
}

export async function restoreStoredDocument(id: string) {
  const db = await getDb();
  const rows = await db
    .update(sasDocuments)
    .set({ deletedAt: null })
    .where(and(eq(sasDocuments.id, id), isNotNull(sasDocuments.deletedAt)))
    .returning({ id: sasDocuments.id });
  if (!rows.length) throw new Error("Document introuvable dans la corbeille.");
}

// Suppression définitive, seulement depuis la corbeille et à la demande de la personne.
export async function deleteStoredDocumentForever(id: string) {
  const db = await getDb();
  const rows = await db
    .delete(sasDocuments)
    .where(and(eq(sasDocuments.id, id), isNotNull(sasDocuments.deletedAt)))
    .returning({ id: sasDocuments.id });
  if (!rows.length) throw new Error("Document introuvable dans la corbeille.");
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
    return [
      {
        label,
        kind: entry.kind,
        value: label.endsWith("_NOM") ? (entry.surname ?? entry.value) : entry.value,
      },
    ];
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
export async function saveAnswer(
  documentId: string,
  request: string,
  answerLabeled: string,
  userId: string,
) {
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

// Contrôle commun avant tout envoi (à l'IA ou copié pour Claude) : document et demande.
// Le document a été relu (mots à vérifier traités à la validation) ; la demande, saisie librement,
// est contrôlée ici, mots à vérifier compris, sauf ceux que la personne a confirmés.
export async function controlerEnvoiSas(
  labeledText: string,
  request: string,
  motsVerifies: string[] = [],
) {
  await controlerSortie([
    { nom: "Le document", texte: labeledText },
    { nom: "La demande", texte: request, verifierMots: true, motsAcceptes: motsVerifies },
  ]);
}

// Approbation d'envoi (lot L2 de l'audit, directive du 3 décembre § 5.2), voir approbation.ts :
// 1. prepareAsk relit la version validée enregistrée, la contrôle, construit le message EXACT qui
//    partira (consignes + demande + texte étiqueté), fige la destination (fournisseur et modèle) et
//    renvoie tout ce contenu à la personne, avec un jeton lié à sa session, à usage unique ;
// 2. askAi, sur confirmation, consomme le jeton, vérifie que le document n'a pas changé de version
//    et que la destination est la même, refait le contrôle commun puis envoie ce contenu-là.
const ga = globalThis as unknown as { __jmRegistreSas?: Registre };
const registre = (ga.__jmRegistreSas ??= creerRegistre({ ttlMs: 15 * 60_000 }));

export async function prepareAsk(
  documentId: string,
  request: string,
  motsVerifies: string[],
  qui: Personne,
) {
  const doc = await storedForAi(documentId);
  await controlerEnvoiSas(doc.labeledText, request, motsVerifies);
  const destination = await destinationIa();
  const envoi = registre.preparer(qui, {
    origine: `sas:${documentId}`,
    system: SYSTEM_PROMPT,
    user: buildClaudeMessage(request, doc.labeledText),
    documents: [{ id: documentId, empreinte: empreinteTexte(doc.labeledText) }],
    destination,
    canaux: [{ nom: "La demande", texte: request, verifierMots: true, motsAcceptes: motsVerifies }],
  });
  return {
    approvalId: envoi.id,
    destination: destination.libelle,
    horsDuPoste: destination.horsDuPoste,
    request,
    // Contenu complet qui partira, tel quel : consignes et message (demande + texte étiqueté).
    consignes: envoi.system,
    message: envoi.user,
    caracteres: envoi.system.length + envoi.user.length,
    expireLe: new Date(envoi.expireLe).toISOString(),
  };
}

export async function askAi(approvalId: string, qui: Personne) {
  const envoi = registre.consommer(approvalId, qui);
  const documentId = envoi.documents[0]!.id;
  const actuel = await storedForAi(documentId).catch(() => null);
  verifierVersions(
    envoi,
    new Map([[documentId, actuel ? empreinteTexte(actuel.labeledText) : null]]),
  );
  verifierDestination(envoi, await destinationIa(envoi.destination.provider));
  const answer = await envoyerApprouve(envoi, await loadTable(), (e) =>
    generateText({
      system: e.system,
      user: e.user,
      timeoutMs: 180_000,
      maxRetries: 1,
      provider: e.destination.provider,
      model: e.destination.modele,
    }),
  );
  if (!answer) throw new Error("Réponse vide de l'IA : réessayez.");
  const request = envoi.canaux[0]?.texte ?? "";
  await saveAnswer(documentId, request, answer, qui.userId);
  return { answer, ...(await restoreAnswer(answer)) };
}

// Copier-coller vers son propre Claude : texte relu depuis la version validée, même contrôle.
export async function copyForClaude(documentId: string, request: string, motsVerifies: string[]) {
  const doc = await storedForAi(documentId);
  await controlerEnvoiSas(doc.labeledText, request, motsVerifies);
  return { message: buildClaudeMessage(request, doc.labeledText) };
}

// Restauration de la réponse de l'IA : étiquettes reconnues remplacées, inconnues signalées.
export async function restoreAnswer(text: string) {
  const table = await loadTable();
  const restored = restore(text, table);
  const known = new Set(table.entries.map((e) => e.label));
  const labels = [...new Set(text.match(/(?<=\[\s*)[A-Za-z_]+_\d+(?=(?:_NOM)?\s*\])/g) ?? [])].map(
    (l) => l.toUpperCase(),
  );
  // Une valeur de la table présente en clair dans la réponse : l'IA l'a deviné, ou elle était déjà là.
  return {
    restored,
    replaced: labels.filter((l) => known.has(l)).length,
    unknown: labels.filter((l) => !known.has(l)),
    alreadyClear: findLeaks(text, table).length,
  };
}
