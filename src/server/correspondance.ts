import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { emptyTable, type Table } from "../lib/pseudonymize";
import { decryptSecret, encryptSecret } from "./crypto";
import { assertOutsideProject, dataDir } from "./data-dir";

// Table de correspondance étiquettes -> vraies valeurs. Exigence du brief : elle reste sur la
// machine de l'utilisatrice et jamais dans un dossier lu par un agent IA. Elle est donc rangée
// dans le dossier des données, hors du projet (ou TABLE_CORRESPONDANCE_PATH), et chiffrée en
// AES-256-GCM avec la clé dérivée de BETTER_AUTH_SECRET.

export function tablePath() {
  const custom = process.env["TABLE_CORRESPONDANCE_PATH"];
  const path = custom ? resolve(custom) : join(dataDir(), "table-correspondance.enc");
  assertOutsideProject(path);
  return path;
}

export async function loadTable(): Promise<Table> {
  const path = tablePath();
  try {
    const sealed = await readFile(path, "utf8");
    const table = JSON.parse(decryptSecret(sealed.trim())) as Table;
    return table.version === 1 && Array.isArray(table.entries) ? table : emptyTable();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyTable();
    throw new Error("Table de correspondance illisible (BETTER_AUTH_SECRET a-t-il changé ?).");
  }
}

// Une mise à jour à la fois : lecture, modification et écriture sans qu'une autre validation
// s'intercale (sinon les entrées ajoutées par l'une seraient perdues).
const g = globalThis as unknown as { __oreegamiTableLock?: Promise<unknown> };

export async function updateTable<T>(change: (table: Table) => T | Promise<T>): Promise<T> {
  const run = (g.__oreegamiTableLock ?? Promise.resolve()).then(async () => {
    const table = await loadTable();
    const result = await change(table);
    await saveTable(table);
    return result;
  });
  g.__oreegamiTableLock = run.catch(() => undefined);
  return run;
}

export async function saveTable(table: Table) {
  const path = tablePath();
  await mkdir(dirname(path), { recursive: true });
  // Écriture atomique : un fichier temporaire, puis renommage.
  const tmp = `${path}.tmp`;
  await writeFile(tmp, encryptSecret(JSON.stringify(table)), "utf8");
  await rename(tmp, path);
}
