import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "./data-dir";

// Transcription locale de la dictée : Whisper `base` en quantification 8 bits, exécuté par
// onnxruntime sur le processeur de la machine. Aucun octet audio ne quitte le poste.
//
// Pourquoi ce moteur et pas Ollama : Ollama ne transcrit pas l'audio — il ne fait que du texte.
// Le modèle de Whisper est donc téléchargé une fois (~145 Mo) dans le dossier de données, puis
// relu du cache : la dictée fonctionne ensuite sans réseau.
//
// Le découpage en 16 kHz est fait par le navigateur (il sait décoder l'opus du micro) : le serveur
// reçoit un WAV prêt à lire, ce qui évite d'embarquer ffmpeg.

const MODELE = "Xenova/whisper-base";
const DOSSIER_MODELES = "modeles/whisper";

let transcriber: Promise<Transcrire> | null = null;

type Transcrire = (
  audio: Float32Array,
  options: { language: string; task: "transcribe" },
) => Promise<{ text?: string }>;

async function preparer() {
  const { env, pipeline } = await import("@huggingface/transformers");
  // Les poids vivent à côté de la base, pas dans le profil de l'utilisateur : le poste reste
  // autonome et une désinstallation du dossier de données efface aussi le modèle.
  const cache = join(dataDir(), DOSSIER_MODELES);
  mkdirSync(cache, { recursive: true });
  env.cacheDir = cache;
  env.allowLocalModels = true;
  return pipeline("automatic-speech-recognition", MODELE, { dtype: "q8" }) as Promise<Transcrire>;
}

function lirePcm16(chemin: string) {
  // WAV 16 bits mono fourni par le navigateur ; on lit l'en-tête une fois, sans dépendance.
  const tampon = readFileSync(chemin);
  let position = 12;
  let format: { canaux: number; taux: number; bits: number } | null = null;
  let donnees: Buffer | null = null;
  while (position + 8 <= tampon.length) {
    const id = tampon.toString("ascii", position, position + 4);
    const taille = tampon.readUInt32LE(position + 4);
    const corps = position + 8;
    if (id === "fmt ") {
      format = {
        canaux: tampon.readUInt16LE(corps + 2),
        taux: tampon.readUInt32LE(corps + 4),
        bits: tampon.readUInt16LE(corps + 14),
      };
    } else if (id === "data") {
      donnees = tampon.subarray(corps, corps + taille);
    }
    position = corps + taille + (taille % 2);
  }
  if (!format || !donnees) throw new Error("Enregistrement illisible.");
  const octets = format.bits / 8;
  const total = Math.floor(donnees.length / (octets * format.canaux));
  const mono = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    mono[i] = donnees.readInt16LE(i * octets * format.canaux) / 32768;
  }
  const cible = 16000;
  if (format.taux === cible) return mono;
  const ratio = format.taux / cible;
  const sortie = new Float32Array(Math.floor(total / ratio));
  for (let i = 0; i < sortie.length; i += 1) {
    const source = i * ratio;
    const bas = Math.floor(source);
    const haut = Math.min(bas + 1, total - 1);
    const debut = mono[bas] ?? 0;
    const fin = mono[haut] ?? debut;
    sortie[i] = debut + (fin - debut) * (source - bas);
  }
  return sortie;
}

/**
 * Transcrit un enregistrement WAV sur cet ordinateur.
 *
 * Le premier appel télécharge le modèle (une fois) et prend donc une minute ; les suivants
 * tournent au rythme du processeur — environ trois fois plus vite que la parole sur un poste
 * de bureau, mesuré à 13,5 s pour 4,8 s d'audio au tout premier lancement.
 */
export async function transcrireLocalement(wav: Uint8Array): Promise<string> {
  const dossier = join(dataDir(), "dictee");
  mkdirSync(dossier, { recursive: true });
  const chemin = join(dossier, `entree-${Date.now()}.wav`);
  writeFileSync(chemin, wav);
  try {
    transcriber ??= preparer();
    const lire = await transcriber;
    const audio = lirePcm16(chemin);
    const resultat = await lire(audio, { language: "french", task: "transcribe" });
    const texte = (resultat.text ?? "").replace(/\s+/g, " ").trim();
    if (texte.length < 2) throw new Error("Aucune parole n'a été reconnue. Parlez près du micro, puis réessayez.");
    return texte;
  } finally {
    const { rmSync } = await import("node:fs");
    try {
      rmSync(chemin, { force: true });
    } catch {
      // Un fichier temporaire resté en place ne bloque rien : le dossier est purgé au démarrage.
    }
  }
}
