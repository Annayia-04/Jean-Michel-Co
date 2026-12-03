// Teste la lecture du WAV de dictée (src/lib/wav.ts) et les interrupteurs du profil confidentiel
// (src/lib/fonctions-coupees.ts), sans modèle, sans micro, sans réseau : les fichiers audio sont
// fabriqués en mémoire (silence et sinusoïde), aucun enregistrement réel.
// Usage : npm run test:dictee

import { lireWav, WavRefuse } from "../src/lib/wav";
import { MAX_DICTATION_SECONDS } from "../src/lib/instruction-schema";
import {
  ESPACE_RH_ACTIF,
  GMAIL_ACTIF,
  TRANSCRIPTION_EN_LIGNE_ACTIVE,
  TRI_CV_ACTIF,
} from "../src/lib/fonctions-coupees";

let echecs = 0;
let verifications = 0;
function verifier(nom: string, ok: boolean, detail = "") {
  verifications++;
  if (!ok) echecs++;
  console.log(`${ok ? "OK  " : "ÉCHEC"} ${nom}${detail ? ` (${detail})` : ""}`);
}

function wav(o: {
  secondes: number;
  taux?: number;
  canaux?: number;
  bits?: number;
  code?: number;
}) {
  const taux = o.taux ?? 16_000;
  const canaux = o.canaux ?? 1;
  const bits = o.bits ?? 16;
  const code = o.code ?? 1;
  const n = Math.round(o.secondes * taux);
  const donnees = n * canaux * (bits / 8);
  const b = new Uint8Array(44 + donnees);
  const v = new DataView(b.buffer);
  const ecrire = (at: number, t: string) => [...t].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  ecrire(0, "RIFF");
  v.setUint32(4, 36 + donnees, true);
  ecrire(8, "WAVE");
  ecrire(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, code, true);
  v.setUint16(22, canaux, true);
  v.setUint32(24, taux, true);
  v.setUint32(28, taux * canaux * (bits / 8), true);
  v.setUint16(32, canaux * (bits / 8), true);
  v.setUint16(34, bits, true);
  ecrire(36, "data");
  v.setUint32(40, donnees, true);
  if (bits === 16) {
    for (let i = 0; i < n; i++) {
      v.setInt16(44 + i * canaux * 2, Math.round(Math.sin(i / 10) * 8000), true);
    }
  }
  return b;
}
const refuse = (octets: Uint8Array) => {
  try {
    lireWav(octets);
    return false;
  } catch (e) {
    return e instanceof WavRefuse;
  }
};

console.log("--- Lecture du WAV (§ 5.4) ---");
const mono = lireWav(wav({ secondes: 2 }));
verifier("WAV 16 kHz mono accepté", mono.length === 32_000);
const stereo = lireWav(wav({ secondes: 2, taux: 44_100, canaux: 2 }));
verifier(
  "WAV 44,1 kHz stéréo ramené à 16 kHz",
  Math.abs(stereo.length - 32_000) <= 1,
  `${stereo.length} échantillons`,
);
verifier(
  "valeurs entre -1 et 1",
  mono.every((x) => x >= -1 && x <= 1),
);
verifier("flottant 32 bits refusé", refuse(wav({ secondes: 1, code: 3, bits: 32 })));
verifier("8 bits refusé", refuse(wav({ secondes: 1, bits: 8 })));
verifier("3 canaux refusé", refuse(wav({ secondes: 1, canaux: 3 })));
verifier("fréquence 96 kHz refusée", refuse(wav({ secondes: 1, taux: 96_000 })));
verifier("trop court refusé", refuse(wav({ secondes: 0.1 })));
verifier(
  `plus de ${MAX_DICTATION_SECONDS} s refusé`,
  refuse(wav({ secondes: MAX_DICTATION_SECONDS + 10, taux: 8_000 })),
);
verifier(
  "fichier qui n'est pas un WAV refusé",
  refuse(new TextEncoder().encode("ceci n'est pas un enregistrement audio, juste du texte")),
);
verifier("en-tête tronqué refusé", refuse(wav({ secondes: 1 }).subarray(0, 30)));
const tronque = wav({ secondes: 1 });
verifier(
  "données annoncées plus longues que le fichier : lecture bornée",
  lireWav(tronque.subarray(0, 44 + 16_000)).length === 8_000,
);

console.log("\n--- Interrupteurs du profil de démonstration (P2, P5, P10) ---");
verifier("transcription en ligne coupée (P2)", TRANSCRIPTION_EN_LIGNE_ACTIVE === false);
verifier("Gmail coupé (P5)", GMAIL_ACTIF === false);
verifier("espace RH coupé (P5)", ESPACE_RH_ACTIF === false);
verifier("lancement d'un tri de CV coupé (P10)", TRI_CV_ACTIF === false);

console.log(
  `\n${verifications} vérifications exécutées, 0 ignorée. ${echecs ? `${echecs} échec(s).` : "Tout est conforme."}`,
);
process.exit(echecs ? 1 : 0);
