import { and, desc, eq, isNull } from "drizzle-orm";
import { restore } from "../lib/pseudonymize";
import { fieldsOf } from "../lib/templates";
import { loadTable } from "./correspondance";
import { getDb } from "./db/client";
import { contractTemplates, user } from "./db/schema";
import { labelValues, storedForAi } from "./sas";

// Modèles de contrat : fabriqués dans l'outil à partir d'un contrat stocké, sans que le texte
// d'origine soit lu ailleurs que sur cette machine. Les données de l'ancien salarié sont
// remplacées par des champs ; il n'en reste aucune trace dans le modèle enregistré.

export async function templateSource(documentId: string) {
  const doc = await storedForAi(documentId);
  return {
    fileName: doc.fileName,
    labeledText: doc.labeledText,
    labels: await labelValues(doc.labeledText),
  };
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type TemplateInput = {
  documentId: string;
  name: string;
  variables: { label: string; field: string }[]; // étiquettes qui deviennent des champs
  passages: { text: string; field: string }[]; // passages en clair qui deviennent des champs
};

export async function createTemplate(input: TemplateInput, userId: string) {
  const doc = await storedForAi(input.documentId);
  let body = doc.labeledText;
  for (const v of input.variables) {
    // L'étiquette et sa variante « nom seul » ([PERSONNE_2_NOM]) deviennent le même champ.
    body = body.replace(
      new RegExp(`\\[\\s*${escapeRegExp(v.label)}(?:_NOM)?\\s*\\]`, "g"),
      `{{${v.field}}}`,
    );
  }
  const missing: string[] = [];
  for (const p of input.passages) {
    if (!body.includes(p.text)) missing.push(p.text);
    body = body.split(p.text).join(`{{${p.field}}}`);
  }
  if (missing.length)
    throw new Error(`Passage introuvable dans le contrat : « ${missing.join(" », « ")} ».`);
  if (fieldsOf(body).length === 0)
    throw new Error("Choisissez au moins une donnée à transformer en champ.");
  const db = await getDb();
  const [row] = await db
    .insert(contractTemplates)
    .values({ name: input.name, body, createdBy: userId })
    .returning({ id: contractTemplates.id });
  return { id: row?.id ?? "" };
}

export async function listTemplates() {
  const db = await getDb();
  const rows = await db
    .select({
      id: contractTemplates.id,
      name: contractTemplates.name,
      body: contractTemplates.body,
      createdAt: contractTemplates.createdAt,
      author: user.name,
    })
    .from(contractTemplates)
    .leftJoin(user, eq(user.id, contractTemplates.createdBy))
    .where(isNull(contractTemplates.deletedAt))
    .orderBy(desc(contractTemplates.createdAt));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    fields: fieldsOf(r.body).length,
    createdAt: r.createdAt.toISOString(),
    author: r.author,
  }));
}

// Modèle prêt à remplir : données fixes de l'employeur remises (affichage local), champs listés.
export async function templateForFill(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({ name: contractTemplates.name, body: contractTemplates.body })
    .from(contractTemplates)
    .where(and(eq(contractTemplates.id, id), isNull(contractTemplates.deletedAt)));
  if (!row) throw new Error("Modèle introuvable.");
  const body = restore(row.body, await loadTable());
  return { name: row.name, body, fields: fieldsOf(body) };
}

export async function deleteTemplate(id: string) {
  const db = await getDb();
  await db
    .update(contractTemplates)
    .set({ deletedAt: new Date() })
    .where(eq(contractTemplates.id, id));
}
