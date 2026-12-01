import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_DICTATION_SECONDS } from "@/lib/instruction-schema";

// Enregistrement du micro pour la consigne vocale. Rien ne s'exécute au chargement du module
// (rendu côté serveur) : le micro n'est demandé qu'au clic sur « Enregistrer ».

export type RecorderStatus = "idle" | "starting" | "recording";

// Formats préférés, dans l'ordre ; à défaut, celui que choisit le navigateur.
const PREFERRED_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];
// Niveau en dessous duquel on considère que le micro n'a rien capté pendant tout l'enregistrement.
const SILENCE_LEVEL = 0.02;

// Raison pour laquelle la dictée est impossible dans ce navigateur, ou null.
export function dictationUnavailableReason(): string | null {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return "La dictée n'est possible que sur une adresse sécurisée (https). Vous pouvez taper la consigne.";
  }
  if (typeof MediaRecorder === "undefined") {
    return "Ce navigateur ne permet pas d'enregistrer le micro. Vous pouvez taper la consigne.";
  }
  return null;
}

function micErrorMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "L'accès au micro a été refusé. Autorisez-le avec l'icône à gauche de l'adresse du site, puis réessayez.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "Aucun micro n'a été détecté. Branchez-en un, puis réessayez.";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "Le micro est déjà utilisé par une autre application. Fermez-la, puis réessayez.";
  }
  return "Impossible de démarrer l'enregistrement.";
}

function extensionFor(type: string) {
  if (type.includes("mp4")) return "mp4";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("wav")) return "wav";
  if (type.includes("mpeg")) return "mp3";
  return "webm";
}

type Session = {
  stream: MediaStream;
  recorder: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  timer: ReturnType<typeof setInterval> | undefined;
  audio: AudioContext | null;
  peak: number;
  discard: boolean;
};

function release(s: Session) {
  clearInterval(s.timer);
  s.stream.getTracks().forEach((t) => t.stop());
  void s.audio?.close().catch(() => undefined);
}

export function useVoiceRecorder(options: {
  onRecorded: (file: File) => void;
  onError: (message: string) => void;
}) {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [elapsed, setElapsed] = useState(0); // secondes
  const [level, setLevel] = useState(0); // de 0 à 1
  const handlers = useRef(options);
  const session = useRef<Session | null>(null);
  const starting = useRef(false);
  const alive = useRef(true);
  // Incrémenté par cancel() : une autorisation du micro obtenue après coup est ignorée.
  const generation = useRef(0);

  useEffect(() => {
    handlers.current = options;
  });

  const stop = useCallback(() => {
    const s = session.current;
    if (s && s.recorder.state !== "inactive") s.recorder.stop();
  }, []);

  // Abandon (fenêtre fermée) : rien n'est transcrit et le micro est libéré tout de suite.
  const cancel = useCallback(() => {
    generation.current++;
    starting.current = false;
    const s = session.current;
    session.current = null;
    if (s) {
      s.discard = true;
      if (s.recorder.state !== "inactive") s.recorder.stop();
      release(s);
    }
    if (alive.current) {
      setStatus("idle");
      setLevel(0);
    }
  }, []);

  // Compatible avec le double montage de React en développement.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancel();
    };
  }, [cancel]);

  const start = useCallback(async () => {
    if (session.current || starting.current) return;
    const unavailable = dictationUnavailableReason();
    if (unavailable) {
      handlers.current.onError(unavailable);
      return;
    }
    const gen = generation.current;
    starting.current = true;
    setStatus("starting");
    // Créé pendant le clic pour être actif ; sert seulement à afficher le niveau sonore.
    let audio: AudioContext | null = null;
    try {
      audio = new AudioContext();
    } catch {
      audio = null;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (error) {
      void audio?.close().catch(() => undefined);
      if (alive.current && gen === generation.current) {
        starting.current = false;
        setStatus("idle");
        handlers.current.onError(micErrorMessage(error));
      }
      return;
    }
    // La fenêtre a été fermée pendant la demande d'autorisation : on coupe le micro aussitôt.
    if (!alive.current || gen !== generation.current) {
      stream.getTracks().forEach((t) => t.stop());
      void audio?.close().catch(() => undefined);
      return;
    }
    starting.current = false;

    const mimeType = PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 32_000,
      });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      void audio?.close().catch(() => undefined);
      setStatus("idle");
      handlers.current.onError("Impossible de démarrer l'enregistrement.");
      return;
    }

    let analyser: AnalyserNode | null = null;
    if (audio) {
      try {
        analyser = audio.createAnalyser();
        analyser.fftSize = 512;
        audio.createMediaStreamSource(stream).connect(analyser);
      } catch {
        analyser = null;
      }
    }
    const samples = analyser ? new Uint8Array(analyser.fftSize) : null;

    const s: Session = {
      stream,
      recorder,
      chunks: [],
      startedAt: Date.now(),
      timer: undefined,
      audio,
      peak: 0,
      discard: false,
    };
    // Minuteur calculé sur l'horloge (il reste juste même si l'onglet passe en arrière-plan).
    s.timer = setInterval(() => {
      const seconds = (Date.now() - s.startedAt) / 1000;
      // On n'attend jamais la reprise de l'AudioContext : sans lui, pas de niveau, mais l'enregistrement continue.
      if (analyser && samples && s.audio?.state === "running") {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / samples.length);
        s.peak = Math.max(s.peak, rms);
        setLevel(Math.round(Math.min(1, rms * 4) * 20) / 20);
      }
      setElapsed(Math.floor(seconds));
      if (seconds >= MAX_DICTATION_SECONDS) stop();
    }, 100);

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) s.chunks.push(e.data);
    };
    recorder.onstop = () => {
      const silent = s.audio?.state === "running" && s.peak < SILENCE_LEVEL;
      release(s);
      if (session.current === s) session.current = null;
      if (!alive.current) return;
      setStatus("idle");
      setLevel(0);
      if (s.discard) return;
      const type = (recorder.mimeType || mimeType || "audio/webm").split(";")[0] ?? "audio/webm";
      const blob = new Blob(s.chunks, { type });
      if (Date.now() - s.startedAt < 1000 || blob.size === 0) {
        handlers.current.onError("Enregistrement trop court : parlez au moins une seconde.");
      } else if (silent) {
        handlers.current.onError(
          "Aucun son n'a été capté. Vérifiez le micro utilisé par l'ordinateur, puis réessayez.",
        );
      } else {
        handlers.current.onRecorded(new File([blob], `consigne.${extensionFor(type)}`, { type }));
      }
    };
    // Micro débranché pendant l'enregistrement : on garde ce qui a été dit.
    stream.getAudioTracks()[0]?.addEventListener("ended", stop);

    session.current = s;
    recorder.start(1000);
    setElapsed(0);
    setStatus("recording");
  }, [stop]);

  return { status, elapsed, level, start, stop, cancel };
}
