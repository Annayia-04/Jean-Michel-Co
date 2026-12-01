import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// Dossier des données locales : base embarquée (PGlite), boîte d'envoi de test, table de
// correspondance. Exigence du brief : rien de sensible dans le dossier du projet, que lisent les
// agents IA de développement. Par défaut : %LOCALAPPDATA%\Tamis-Signarama (Windows) ou
// ~/.local/share/Tamis-Signarama ; modifiable avec TAMIS_DATA_DIR (par exemple un disque chiffré).

export function dataDir() {
  const custom = process.env["TAMIS_DATA_DIR"];
  const dir = custom
    ? resolve(custom)
    : join(process.env["LOCALAPPDATA"] ?? join(homedir(), ".local", "share"), "Tamis-Signarama");
  assertOutsideProject(dir);
  mkdirSync(dir, { recursive: true });
  return dir;
}

// Refuse tout emplacement situé dans le dossier du projet.
export function assertOutsideProject(path: string) {
  const project = resolve(process.cwd()).toLowerCase();
  const target = resolve(path).toLowerCase();
  if (target === project || target.startsWith(`${project}\\`) || target.startsWith(`${project}/`)) {
    throw new Error(
      `Données sensibles refusées dans le dossier du projet (${path}). Choisissez un dossier extérieur avec TAMIS_DATA_DIR.`,
    );
  }
}

// Ancienne base de développement (.data/pglite dans le projet) : déplacée une seule fois vers le
// dossier des données, pour garder comptes et campagnes. Appelé avant d'ouvrir la base.
export function migrateLegacyDatabase(target: string) {
  const legacy = resolve(".data", "pglite");
  if (!existsSync(legacy) || existsSync(target)) return;
  try {
    renameSync(legacy, target);
  } catch {
    // Autre disque : copie puis suppression de l'ancienne base.
    cpSync(legacy, target, { recursive: true });
    rmSync(legacy, { recursive: true, force: true });
  }
  console.warn(`Base de développement déplacée hors du projet : ${target}`);
}
