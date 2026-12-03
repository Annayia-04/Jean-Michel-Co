import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createWriteStream, existsSync, mkdirSync, statSync } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import { totalmem } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import yauzl from "yauzl";
import { dataDir } from "./data-dir";

// Moteur d'inférence local, géré par l'application.
//
// Pourquoi ce module existe : le poste d'un utilisateur final ne doit avoir **rien** à installer
// (ni Node, ni Ollama). Le mode « local » parlait jusqu'ici à un Ollama supposé déjà lancé sur
// 127.0.0.1:11434 — vrai sur une machine de développeur, faux partout ailleurs. Ici, l'application
// récupère elle-même le binaire, le range dans son dossier de données, le démarre et le surveille.
//
// Le téléchargement est repris par tranche (HTTP Range) : un réseau qui lâche au bout d'1 Go ne
// fait pas repartir de zéro.

// Version figée et empreinte vérifiée (R5). « latest » faisait entrer n'importe quelle version
// publiée la nuit précédente, sans moyen de savoir si le fichier reçu était bien le leur.
const VERSION_MOTEUR = "0.40.19";
const EMPREINTE_MOTEUR = "0114b9f103d783b96f14390cf7f11d0fa360040b3ee9941f370fdee503cca308";
const URL_MOTEUR = `https://github.com/ollama/ollama/releases/download/v${VERSION_MOTEUR}/ollama-windows-amd64.zip`;
const PORT_MOTEUR = 11434;

export type Progression = (etape: string, avance: number, total: number, texte?: string) => void;

function dossierMoteur() {
  return join(dataDir(), "moteur");
}

export function cheminMoteur() {
  return join(dossierMoteur(), "ollama.exe");
}

export function moteurInstalle() {
  return existsSync(cheminMoteur());
}

/** Taille du fichier déjà téléchargé, ou 0 : c'est le point de reprise. */
async function dejaTelecharge(fichier: string) {
  try {
    return statSync(fichier).size;
  } catch {
    return 0;
  }
}

/**
 * Télécharge le zip du moteur, en reprenant là où l'on s'était arrêté.
 * `onProgress` reçoit des octets, pas des pourcentages : l'appelant décide comment l'afficher.
 */
export async function telechargerMoteur(onProgress: Progression) {
  const dossier = dossierMoteur();
  mkdirSync(dossier, { recursive: true });
  const zip = join(dossier, "ollama.zip");
  const partiel = `${zip}.partiel`;

  let recu = await dejaTelecharge(partiel);
  const entetes: Record<string, string> = { "user-agent": "jean-michel" };
  if (recu > 0) entetes["range"] = `bytes=${recu}-`;

  const reponse = await fetch(URL_MOTEUR, { headers: entetes, redirect: "follow" });
  if (!reponse.ok || !reponse.body) {
    throw new Error(
      `Téléchargement impossible (${reponse.status}). Vérifiez la connexion, puis réessayez : la reprise repartira de ${Math.round(recu / 1024 / 1024)} Mo.`,
    );
  }
  // 206 = reprise acceptée ; 200 = le serveur renvoie tout, on repart de zéro.
  if (reponse.status === 200 && recu > 0) recu = 0;

  const longueur = Number(reponse.headers.get("content-length") ?? 0) + recu;
  const total = longueur || Number(reponse.headers.get("x-total-size") ?? 0);

  const sortie = createWriteStream(partiel, { flags: recu > 0 ? "a" : "w" });
  let ecrit = recu;
  const corps = Readable.fromWeb(reponse.body as Parameters<typeof Readable.fromWeb>[0]);
  await new Promise<void>((resoudre, rejeter) => {
    corps.on("data", (morceau: Buffer) => {
      ecrit += morceau.length;
      onProgress("moteur", ecrit, total, "Téléchargement du moteur local");
    });
    corps.on("error", rejeter);
    sortie.on("error", rejeter);
    sortie.on("finish", () => resoudre());
    corps.pipe(sortie);
  });

  if (total > 0 && ecrit < total) {
    throw new Error("Téléchargement interrompu. Relancez : il reprendra où il s'est arrêté.");
  }
  await rename(partiel, zip);
  await verifierEmpreinte(zip);
  return zip;
}

/** Calcule l'empreinte du fichier téléchargé et refuse de l'exécuter si elle ne correspond pas. */
async function verifierEmpreinte(fichier: string) {
  const empreinte = await new Promise<string>((resoudre, rejeter) => {
    const hachage = createHash("sha256");
    const flux = createReadStream(fichier);
    flux.on("error", rejeter);
    flux.on("data", (morceau) => hachage.update(morceau));
    flux.on("end", () => resoudre(hachage.digest("hex")));
  });
  if (empreinte !== EMPREINTE_MOTEUR) {
    await unlink(fichier).catch(() => undefined);
    throw new Error(
      `Le fichier du moteur ne correspond pas à l'empreinte attendue pour la version ${VERSION_MOTEUR}. Il a été supprimé : relancez le téléchargement.`,
    );
  }
}

/** Décompresse le zip du moteur, en conservant l'arborescence (les DLL CUDA sont dans des sous-dossiers). */
export async function dezipperMoteur(zip: string, onProgress?: Progression) {
  const dossier = dossierMoteur();
  const entrees: { nom: string; compresse: number; decompresse: number }[] = [];

  await new Promise<void>((resoudre, rejeter) => {
    yauzl.open(zip, { lazyEntries: true }, (erreur, archive) => {
      if (erreur || !archive) return rejeter(erreur ?? new Error("Archive illisible."));
      archive.on("error", rejeter);
      archive.on("end", () => resoudre());
      archive.on("entry", (entree: yauzl.Entry) => {
        if (/\/$/.test(entree.fileName)) {
          mkdirSync(join(dossier, entree.fileName), { recursive: true });
          return archive.readEntry();
        }
        entrees.push({
          nom: entree.fileName,
          compresse: entree.compressedSize,
          decompresse: entree.uncompressedSize,
        });
        archive.openReadStream(entree, (err, flux) => {
          if (err || !flux)
            return rejeter(err ?? new Error(`Lecture impossible : ${entree.fileName}`));
          const cible = join(dossier, entree.fileName);
          mkdirSync(join(cible, ".."), { recursive: true });
          const sortie = createWriteStream(cible);
          flux.on("error", rejeter);
          sortie.on("error", rejeter);
          sortie.on("finish", () => {
            onProgress?.(
              "dezip",
              entrees.reduce((n, e) => n + e.decompresse, 0),
              0,
              "Installation du moteur local",
            );
            archive.readEntry();
          });
          flux.pipe(sortie);
        });
      });
      archive.readEntry();
    });
  });

  await unlink(zip).catch(() => undefined);
}

/** Le moteur répond-il déjà sur son port ? */
export async function moteurRepond() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT_MOTEUR}/api/tags`, {
      signal: AbortSignal.timeout(1500),
    });
    return r.ok;
  } catch {
    return false;
  }
}

let processus: ChildProcess | null = null;

// Déchargement après inactivité : sans cela, le modèle reste en mémoire vidéo et le poste
// s'essouffle au fil de la journée. Dix minutes, la même durée que `keep_alive` côté requête.
const INACTIVITE_MS = 10 * 60 * 1000;
let minuterieDecharge: NodeJS.Timeout | null = null;

// Générations en cours : tant qu'il y en a une, aucun déchargement (il couperait la réponse).
let generationsEnCours = 0;

/** Entoure une génération : pas de déchargement pendant, minuterie relancée après. */
export async function suivreGeneration<T>(generer: () => Promise<T>): Promise<T> {
  generationsEnCours += 1;
  if (minuterieDecharge) clearTimeout(minuterieDecharge);
  minuterieDecharge = null;
  try {
    return await generer();
  } finally {
    generationsEnCours -= 1;
    noterActivite();
  }
}

/** Appelé après chaque génération : repousse le déchargement. */
export function noterActivite() {
  if (minuterieDecharge) clearTimeout(minuterieDecharge);
  minuterieDecharge = null;
  if (generationsEnCours > 0) return;
  minuterieDecharge = setTimeout(() => {
    if (generationsEnCours === 0) void dechargerModeles();
  }, INACTIVITE_MS);
  // Ne bloque pas l'arrêt du processus pour une simple minuterie.
  minuterieDecharge.unref?.();
}

/** Demande au moteur de vider la mémoire vidéo : `keep_alive: 0` décharge les modèles. */
export async function dechargerModeles() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT_MOTEUR}/api/ps`, {
      signal: AbortSignal.timeout(2000),
    });
    const { models } = (await r.json()) as { models?: { name: string }[] };
    for (const modele of models ?? []) {
      await fetch(`http://127.0.0.1:${PORT_MOTEUR}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: modele.name, keep_alive: 0 }),
        signal: AbortSignal.timeout(4000),
      }).catch(() => undefined);
    }
  } catch {
    // Moteur arrêté : rien à décharger.
  }
}

/** Mémoire totale de la machine, en Go : sert à choisir la quantification du cache KV. */
function ramTotaleGo() {
  return Math.round(totalmem() / 1024 ** 3);
}

/** Démarre le moteur s'il ne tourne pas déjà, et attend qu'il réponde. */
export async function demarrerMoteur(attenteMs = 30000) {
  if (await moteurRepond()) return;
  if (!moteurInstalle()) throw new Error("Le moteur local n'est pas encore installé.");

  enregistrerArret();
  processus = spawn(cheminMoteur(), ["serve"], {
    cwd: dossierMoteur(),
    env: {
      ...process.env,
      OLLAMA_HOST: `127.0.0.1:${PORT_MOTEUR}`,
      // Fenêtre d'attention optimisée : sans elle, Ollama refuse la quantification du cache KV.
      OLLAMA_FLASH_ATTENTION: "1",
      // Cache KV en fp8 par défaut : moitié moins de mémoire que le fp16, écart de qualité
      // négligeable. Sur un poste sous 16 Go, le cache entier (int4) prend le relais : encore
      // deux fois moins de mémoire, au prix d'un peu de finesse sur les longs contextes.
      OLLAMA_KV_CACHE_TYPE: ramTotaleGo() < 16 ? "q4_0" : "q8_0",
    },
    stdio: "ignore",
    windowsHide: true,
    detached: false,
  });
  // Si le processus meurt, on oublie la référence : le prochain appel retentera un démarrage.
  processus.on("exit", () => {
    processus = null;
  });

  const limite = Date.now() + attenteMs;
  while (Date.now() < limite) {
    if (await moteurRepond()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Le moteur local n'a pas répondu au démarrage.");
}

// Ceinture et bretelles : si le processus Node s'arrête sans passer par la coque (serveur de
// développement, arrêt brutal), le moteur ne doit pas rester en vie avec le modèle en mémoire.
let arretEnregistre = false;
function enregistrerArret() {
  if (arretEnregistre) return;
  arretEnregistre = true;
  process.once("exit", () => arreterMoteur());
  process.once("SIGINT", () => arreterMoteur());
  process.once("SIGTERM", () => arreterMoteur());
}

/** Arrête le moteur (appelé à la fermeture de l'application). */
export function arreterMoteur() {
  if (processus && !processus.killed) {
    processus.kill();
    processus = null;
  }
}

/** Écrit un fichier de verrou pour qu'un second lancement n'installe pas deux fois. */
export async function verrouInstallation() {
  const verrou = join(dossierMoteur(), "installation.lock");
  mkdirSync(dossierMoteur(), { recursive: true });
  try {
    const f = await open(verrou, "wx");
    await f.close();
    return verrou;
  } catch {
    return null;
  }
}
