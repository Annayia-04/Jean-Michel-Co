import { MAX_AUDIO_MB, MAX_DICTATION_SECONDS } from "./instruction-schema";

// Lecture d'un WAV de dictée, côté serveur, sans fichier temporaire ni dépendance (directive du
// 3 décembre, § 5.4). Partie pure : testée par scripts/tester-dictee.ts.
//
// On n'accepte que ce que le navigateur produit (src/lib/audio-wav.ts) ou un WAV équivalent :
// PCM entier 16 bits, 1 ou 2 canaux, 8 à 48 kHz, durée et taille bornées. Tout le reste est
// refusé avec un message simple, avant de charger le modèle.

export class WavRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WavRefuse";
  }
}

const CIBLE_HZ = 16_000;
const DUREE_MIN_S = 0.3;
// Marge sur la limite d'enregistrement de l'interface (arrondi, fin du dernier morceau).
const DUREE_MAX_S = MAX_DICTATION_SECONDS + 5;

export function lireWav(octets: Uint8Array): Float32Array {
  if (octets.length > MAX_AUDIO_MB * 1024 * 1024) {
    throw new WavRefuse(`Enregistrement trop lourd (${MAX_AUDIO_MB} Mo maximum).`);
  }
  if (octets.length < 44) throw new WavRefuse("Enregistrement vide ou trop court.");
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  const ascii = (debut: number) => String.fromCharCode(...octets.subarray(debut, debut + 4));
  if (ascii(0) !== "RIFF" || ascii(8) !== "WAVE") {
    throw new WavRefuse("Enregistrement illisible (format WAV attendu).");
  }

  let format: { code: number; canaux: number; taux: number; bits: number } | null = null;
  let donnees: { debut: number; taille: number } | null = null;
  let position = 12;
  while (position + 8 <= octets.length) {
    const id = ascii(position);
    const taille = vue.getUint32(position + 4, true);
    const corps = position + 8;
    if (corps + taille > octets.length && id !== "data") {
      throw new WavRefuse("Enregistrement illisible (en-tête tronqué).");
    }
    if (id === "fmt ") {
      if (taille < 16) throw new WavRefuse("Enregistrement illisible (en-tête incomplet).");
      format = {
        code: vue.getUint16(corps, true),
        canaux: vue.getUint16(corps + 2, true),
        taux: vue.getUint32(corps + 4, true),
        bits: vue.getUint16(corps + 14, true),
      };
    } else if (id === "data") {
      // Taille annoncée plus grande que le fichier : on lit ce qui est là, pas au-delà.
      donnees = { debut: corps, taille: Math.min(taille, octets.length - corps) };
      break;
    }
    position = corps + taille + (taille % 2);
  }
  if (!format || !donnees) throw new WavRefuse("Enregistrement illisible (en-tête manquant).");
  if (format.code !== 1 || format.bits !== 16) {
    throw new WavRefuse("Enregistrement refusé : PCM 16 bits attendu.");
  }
  if (format.canaux < 1 || format.canaux > 2) {
    throw new WavRefuse("Enregistrement refusé : mono ou stéréo attendu.");
  }
  if (format.taux < 8_000 || format.taux > 48_000) {
    throw new WavRefuse("Enregistrement refusé : fréquence d'échantillonnage inattendue.");
  }
  const parEchantillon = 2 * format.canaux;
  const total = Math.floor(donnees.taille / parEchantillon);
  const duree = total / format.taux;
  if (duree < DUREE_MIN_S) throw new WavRefuse("Enregistrement vide ou trop court.");
  if (duree > DUREE_MAX_S) {
    throw new WavRefuse(`Enregistrement trop long (${MAX_DICTATION_SECONDS} secondes au plus).`);
  }

  // Premier canal seulement (le micro est mono), puis rééchantillonnage linéaire vers 16 kHz.
  const mono = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    mono[i] = vue.getInt16(donnees.debut + i * parEchantillon, true) / 32768;
  }
  if (format.taux === CIBLE_HZ) return mono;
  const ratio = format.taux / CIBLE_HZ;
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
