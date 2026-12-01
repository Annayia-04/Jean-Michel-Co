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
import { DOC_TYPES, KIND_ORDER, guessDocType, type DocType, type SasGroup, type SasPreview } from "../lib/sas";
import { loadTable, updateTable } from "./correspondance";
import { dataDir } from "./data-dir";
import { UnsupportedFormatError } from "./documents";
import { readDocument } from "./ocr";

// Sas : le document d'origine n'est jamais écrit sur le disque. Son texte reste en mémoire le
// temps de la relecture (2 heures au plus), puis il est oublié dès la validation. Seuls la table
// de correspondance (chiffrée) et la version étiquetée validée sont enregistrées.

type Pending = {
  text: string;
  author: string;
  fileName: string;
  docType: DocType;
  createdAt: number;
  ocr: boolean;
  truncated: boolean;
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
  const byLabel = new Map<string, SasGroup>();
  for (const r of res.replacements) {
    const base = r.label.replace(/_NOM$/, "");
    const group = byLabel.get(base) ?? { label: base, kind: r.kind, originals: [], count: 0 };
    group.count++;
    const shown = r.original.replace(/\s+/g, " ").trim();
    if (!group.originals.some((o) => normalize(o) === normalize(shown))) group.originals.push(shown);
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
  };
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
    text: doc.text,
    author: doc.author,
    fileName,
    docType: guessDocType(fileName, doc.text),
    createdAt: Date.now(),
    ocr: doc.ocr,
    truncated: doc.truncated ?? false,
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

// Validation : la table est mise à jour et enregistrée, la version étiquetée est déposée dans le
// dossier « valides » (lu par le connecteur Claude Desktop), et le texte d'origine est oublié.
export async function validateDocument(id: string, choices: ReviewChoices) {
  const p = get(id);
  // Lecture, mise à jour et écriture de la table en une seule opération (pas de perte si deux
  // documents sont validés en même temps).
  const preview = await updateTable((table) => {
    const result = buildPreview(id, p, table, choices);
    if (result.leaks.length) {
      throw new Error(`Données encore visibles : ${result.leaks.join(", ")}. Masquez-les avant de valider.`);
    }
    return result;
  });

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

  pending.delete(id);
  return { ...preview, validatedId: fileId };
}

export function forgetDocument(id: string) {
  pending.delete(id);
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
