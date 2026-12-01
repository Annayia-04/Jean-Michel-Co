import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Dossier des données locales : base embarquée (PGlite), boîte d'envoi de test, table de
// correspondance, documents validés. Exigence du brief : rien de sensible dans le dossier du projet,
// que lisent les agents IA de développement. Par défaut : %LOCALAPPDATA%\Hackathon-Oreegami (Windows)
// ou ~/.local/share/Hackathon-Oreegami ; modifiable avec OREEGAMI_DATA_DIR (par exemple un disque chiffré).
// Sur Vercel (démo en ligne), seul le dossier temporaire est accessible en écriture, et il est vidé à
// chaque redémarrage : ce qui doit durer (base, table de correspondance) est alors dans PostgreSQL.

const FOLDER = "Hackathon-Oreegami";
const OLD_FOLDER = "Tamis-Signarama"; // nom des premières versions, déplacé automatiquement

function moveDir(from: string, to: string) {
  try {
    renameSync(from, to);
  } catch {
    // Autre disque : copie puis suppression de l'original.
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
}

export function dataDir() {
  const custom = process.env["OREEGAMI_DATA_DIR"] ?? process.env["TAMIS_DATA_DIR"];
  const base = process.env["VERCEL"]
    ? tmpdir()
    : (process.env["LOCALAPPDATA"] ?? join(homedir(), ".local", "share"));
  const dir = custom ? resolve(custom) : join(base, FOLDER);
  assertOutsideProject(dir);
  const old = join(base, OLD_FOLDER);
  if (!custom && !existsSync(dir) && existsSync(old)) {
    moveDir(old, dir);
    console.warn(`Dossier des données renommé : ${dir}`);
  }
  mkdirSync(dir, { recursive: true });
  return dir;
}

// Refuse tout emplacement situé dans le dossier du projet.
export function assertOutsideProject(path: string) {
  const project = resolve(process.cwd()).toLowerCase();
  const target = resolve(path).toLowerCase();
  if (target === project || target.startsWith(`${project}\\`) || target.startsWith(`${project}/`)) {
    throw new Error(
      `Données sensibles refusées dans le dossier du projet (${path}). Choisissez un dossier extérieur avec OREEGAMI_DATA_DIR.`,
    );
  }
}

// Ancienne base de développement (.data/pglite dans le projet) : déplacée une seule fois vers le
// dossier des données, pour garder comptes et campagnes. Appelé avant d'ouvrir la base.
export function migrateLegacyDatabase(target: string) {
  const legacy = resolve(".data", "pglite");
  if (!existsSync(legacy) || existsSync(target)) return;
  moveDir(legacy, target);
  console.warn(`Base de développement déplacée hors du projet : ${target}`);
}
