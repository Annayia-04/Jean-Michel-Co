import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { eq, sql } from "drizzle-orm";
import { emptyTable, type Table } from "../lib/pseudonymize";
import { decryptSecret, encryptSecret } from "./crypto";
import { assertOutsideProject, dataDir } from "./data-dir";
import { getDb } from "./db/client";
import { correspondance } from "./db/schema";

// Table de correspondance étiquettes -> vraies valeurs. Exigence du brief : jamais dans un dossier
// lu par un agent IA. Sur le PC, elle est rangée dans le dossier des données, hors du projet (ou
// TABLE_CORRESPONDANCE_PATH). Avec DATABASE_URL (serveur de développement seulement : refusé dans
// l'application de bureau, voir garde-environnement.ts), elle est dans la table « correspondance »
// de PostgreSQL. Dans les deux cas, chiffrée en AES-256-GCM avec la clé dérivée de BETTER_AUTH_SECRET.

const ROW_ID = "principale";
const inDatabase = () => Boolean(process.env["DATABASE_URL"]);

export function tablePath() {
  const custom = process.env["TABLE_CORRESPONDANCE_PATH"];
  const path = custom ? resolve(custom) : join(dataDir(), "table-correspondance.enc");
  assertOutsideProject(path);
  return path;
}

function unseal(sealed: string | undefined): Table {
  if (!sealed) return emptyTable();
  try {
    const table = JSON.parse(decryptSecret(sealed.trim())) as Table;
    return table.version === 1 && Array.isArray(table.entries) ? table : emptyTable();
  } catch {
    throw new Error("Table de correspondance illisible (BETTER_AUTH_SECRET a-t-il changé ?).");
  }
}

async function readSealedFile(): Promise<string | undefined> {
  try {
    return await readFile(tablePath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function loadTable(): Promise<Table> {
  if (inDatabase()) {
    const db = await getDb();
    const [row] = await db
      .select({ sealed: correspondance.sealed })
      .from(correspondance)
      .where(eq(correspondance.id, ROW_ID));
    return unseal(row?.sealed);
  }
  return unseal(await readSealedFile());
}

// Une mise à jour à la fois : lecture, modification et écriture sans qu'une autre validation
// s'intercale (sinon les entrées ajoutées par l'une seraient perdues). Verrou dans le processus,
// et en ligne, verrou de la ligne dans PostgreSQL (plusieurs serveurs peuvent tourner en même temps).
const g = globalThis as unknown as { __oreegamiTableLock?: Promise<unknown> };

export async function updateTable<T>(change: (table: Table) => T | Promise<T>): Promise<T> {
  const run = (g.__oreegamiTableLock ?? Promise.resolve()).then(async () => {
    if (inDatabase()) return updateInDatabase(change);
    const table = await loadTable();
    const result = await change(table);
    await saveTable(table);
    return result;
  });
  g.__oreegamiTableLock = run.catch(() => undefined);
  return run;
}

async function updateInDatabase<T>(change: (table: Table) => T | Promise<T>): Promise<T> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx
      .insert(correspondance)
      .values({ id: ROW_ID, sealed: encryptSecret(JSON.stringify(emptyTable())) })
      .onConflictDoNothing();
    const [row] = await tx
      .select({ sealed: correspondance.sealed })
      .from(correspondance)
      .where(eq(correspondance.id, ROW_ID))
      .for("update");
    const table = unseal(row?.sealed);
    const result = await change(table);
    await tx
      .update(correspondance)
      .set({ sealed: encryptSecret(JSON.stringify(table)), updatedAt: sql`now()` })
      .where(eq(correspondance.id, ROW_ID));
    return result;
  });
}

export async function saveTable(table: Table) {
  if (inDatabase()) {
    const db = await getDb();
    const sealed = encryptSecret(JSON.stringify(table));
    await db
      .insert(correspondance)
      .values({ id: ROW_ID, sealed })
      .onConflictDoUpdate({ target: correspondance.id, set: { sealed, updatedAt: sql`now()` } });
    return;
  }
  const path = tablePath();
  await mkdir(dirname(path), { recursive: true });
  // Écriture atomique : un fichier temporaire, puis renommage.
  const tmp = `${path}.tmp`;
  await writeFile(tmp, encryptSecret(JSON.stringify(table)), "utf8");
  await rename(tmp, path);
}
