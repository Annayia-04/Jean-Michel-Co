// Décodage de l'enregistrement du micro en WAV 16 kHz mono, côté navigateur.
//
// Le micro produit de l'opus (webm) ou de l'aac (mp4), que ni le serveur ni Whisper ne lisent.
// Le navigateur, lui, sait les décoder : `decodeAudioData` puis un rééchantillonnage linéaire
// vers 16 kHz, la fréquence qu'attend le modèle. Le serveur reçoit donc un WAV prêt à lire,
// et l'application n'embarque pas ffmpeg pour une seule conversion.

export async function enregistrementVersWav(blob: Blob): Promise<Blob> {
  const octets = await blob.arrayBuffer();
  const contexte = new OfflineAudioContext(1, 1, 16000);
  const audio = await contexte.decodeAudioData(octets);

  // Rééchantillonnage par interpolation linéaire sur le canal 1 (le micro est mono).
  const source = audio.getChannelData(0);
  const cible = 16000;
  const ratio = audio.sampleRate / cible;
  const total = Math.floor(source.length / ratio);
  const pcm = new Int16Array(total);
  for (let i = 0; i < total; i += 1) {
    const position = i * ratio;
    const bas = Math.floor(position);
    const haut = Math.min(bas + 1, source.length - 1);
    const debut = source[bas] ?? 0;
    const fin = source[haut] ?? debut;
    const valeur = debut + (fin - debut) * (position - bas);
    pcm[i] = Math.max(-1, Math.min(1, valeur)) * 32767;
  }

  const entete = new ArrayBuffer(44);
  const vue = new DataView(entete);
  const ecrire = (position: number, texte: string) => {
    for (let i = 0; i < texte.length; i += 1) vue.setUint8(position + i, texte.charCodeAt(i));
  };
  ecrire(0, "RIFF");
  vue.setUint32(4, 36 + pcm.byteLength, true);
  ecrire(8, "WAVE");
  ecrire(12, "fmt ");
  vue.setUint32(16, 16, true);
  vue.setUint16(20, 1, true); // PCM
  vue.setUint16(22, 1, true); // mono
  vue.setUint32(24, cible, true);
  vue.setUint32(28, cible * 2, true);
  vue.setUint16(32, 2, true);
  vue.setUint16(34, 16, true);
  ecrire(36, "data");
  vue.setUint32(40, pcm.byteLength, true);

  return new Blob([entete, pcm], { type: "audio/wav" });
}
