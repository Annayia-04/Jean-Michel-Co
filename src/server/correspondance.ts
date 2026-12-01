import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { emptyTable, type Table } from "../lib/pseudonymize";
import { decryptSecret, encryptSecret } from "./crypto";

// Table de correspondance étiquettes -> vraies valeurs. Exigence du brief : elle reste sur la
// machine de l'utilisatrice et jamais dans un dossier lu par un agent IA. Elle est donc rangée
// hors du projet (dossier de données de l'utilisateur Windows, ou TABLE_CORRESPONDANCE_PATH)
// et chiffrée en AES-256-GCM avec la clé dérivée de BETTER_AUTH_SECRET.

export function tablePath() {
  const custom = process.env["TABLE_CORRESPONDANCE_PATH"];
  if (custom) return resolve(custom);
  const base = process.env["LOCALAPPDATA"] ?? join(homedir(), ".local", "share");
  return join(base, "Tamis-Signarama", "table-correspondance.enc");
}

// Refuse un emplacement situé dans le dossier du projet (lisible par un agent de développement).
function assertOutsideProject(path: string) {
  const project = resolve(process.cwd());
  if (resolve(path).toLowerCase().startsWith(project.toLowerCase())) {
    throw new Error("La table de correspondance ne doit pas être rangée dans le dossier du projet.");
  }
}

export async function loadTable(): Promise<Table> {
  const path = tablePath();
  assertOutsideProject(path);
  try {
    const sealed = await readFile(path, "utf8");
    const table = JSON.parse(decryptSecret(sealed.trim())) as Table;
    return table.version === 1 && Array.isArray(table.entries) ? table : emptyTable();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyTable();
    throw new Error("Table de correspondance illisible (BETTER_AUTH_SECRET a-t-il changé ?).");
  }
}

export async function saveTable(table: Table) {
  const path = tablePath();
  assertOutsideProject(path);
  await mkdir(dirname(path), { recursive: true });
  // Écriture atomique : un fichier temporaire, puis renommage.
  const tmp = `${path}.tmp`;
  await writeFile(tmp, encryptSecret(JSON.stringify(table)), "utf8");
  await rename(tmp, path);
}
