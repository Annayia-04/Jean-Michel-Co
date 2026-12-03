import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "./data-dir";
import { lireWav } from "../lib/wav";

// Transcription locale de la dictée : Whisper `base` en quantification 8 bits, exécuté par
// onnxruntime sur le processeur de la machine. Aucun octet audio ne quitte le poste.
//
// Pourquoi ce moteur et pas Ollama : Ollama ne transcrit pas l'audio — il ne fait que du texte.
// Le modèle de Whisper est donc téléchargé une fois (~145 Mo) dans le dossier de données, puis
// relu du cache : la dictée fonctionne ensuite sans réseau.
//
// Le découpage en 16 kHz est fait par le navigateur (il sait décoder l'opus du micro) : le serveur
// reçoit un WAV prêt à lire, ce qui évite d'embarquer ffmpeg.
//
// Directive du 3 décembre, § 5.4 :
// - révision du modèle figée (commit du dépôt Hugging Face), pas « main » qui peut changer ;
// - après un échec de chargement (réseau coupé au premier téléchargement…), la promesse mémorisée
//   est oubliée : l'essai suivant recommence au lieu d'échouer à vie ;
// - le WAV est vérifié (PCM 16 bits, 1 ou 2 canaux, fréquence, taille, durée) et lu en mémoire :
//   plus aucun fichier temporaire. Les restes des anciennes versions (dossier `dictee`) sont
//   effacés au premier usage ;
// - ni l'audio ni le texte transcrit ne sont journalisés (ils peuvent contenir un nom).

const MODELE = "Xenova/whisper-base";
// Révision relevée le 3 décembre 2026 sur l'API publique du dépôt (dernière modification
// 2025-12-16). Changer de révision = PR relue.
const REVISION = "64da57285918e20ea79ea5c88eed7197933abaa8";
const DOSSIER_MODELES = "modeles/whisper";

type Transcrire = (
  audio: Float32Array,
  options: { language: string; task: "transcribe" },
) => Promise<{ text?: string }>;

const g = globalThis as unknown as {
  __jmTranscripteur?: Promise<Transcrire> | null;
  __jmDicteeNettoyee?: boolean;
};

async function preparer() {
  const { env, pipeline } = await import("@huggingface/transformers");
  // Les poids vivent à côté de la base, pas dans le profil de l'utilisateur : le poste reste
  // autonome et une désinstallation du dossier de données efface aussi le modèle.
  const cache = join(dataDir(), DOSSIER_MODELES);
  mkdirSync(cache, { recursive: true });
  env.cacheDir = cache;
  env.allowLocalModels = true;
  return pipeline("automatic-speech-recognition", MODELE, {
    dtype: "q8",
    revision: REVISION,
  }) as Promise<Transcrire>;
}

function transcripteur() {
  g.__jmTranscripteur ??= preparer().catch((erreur: unknown) => {
    // Échec (réseau, disque) : on oublie la promesse pour que le prochain essai recommence.
    g.__jmTranscripteur = null;
    throw erreur;
  });
  return g.__jmTranscripteur;
}

// Anciennes versions : le WAV était écrit dans `dictee/` du dossier des données. On vide ce
// dossier une fois par lancement ; il n'est plus utilisé.
function nettoyerAnciensFichiers() {
  if (g.__jmDicteeNettoyee) return;
  g.__jmDicteeNettoyee = true;
  try {
    rmSync(join(dataDir(), "dictee"), { recursive: true, force: true });
  } catch {
    // Dossier verrouillé : rien de bloquant, on réessaiera au prochain lancement.
  }
}

/**
 * Transcrit un enregistrement WAV sur cet ordinateur.
 *
 * Le premier appel télécharge le modèle (une fois) et prend donc une minute ; les suivants
 * tournent au rythme du processeur.
 */
export async function transcrireLocalement(wav: Uint8Array): Promise<string> {
  nettoyerAnciensFichiers();
  // Vérifié avant de charger le modèle : un fichier refusé ne coûte rien.
  const audio = lireWav(wav);
  const lire = await transcripteur();
  const resultat = await lire(audio, { language: "french", task: "transcribe" });
  const texte = (resultat.text ?? "").replace(/\s+/g, " ").trim();
  if (texte.length < 2) {
    throw new Error("Aucune parole n'a été reconnue. Parlez près du micro, puis réessayez.");
  }
  return texte;
}
