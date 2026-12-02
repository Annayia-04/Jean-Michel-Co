import { useCallback, useEffect, useRef, useState } from "react";

// Reconnaissance vocale du navigateur (API Web Speech) en mode « sur l'appareil » uniquement :
// avec processLocally = true, le navigateur doit reconnaître la voix sur cet ordinateur, sans
// l'envoyer à un service distant ; s'il ne peut pas, il renvoie une erreur au lieu de basculer
// sur un serveur. Sans ce mode (navigateur trop ancien ou autre que Chrome / Edge), on ne s'en sert
// pas : la consigne passe alors par la transcription OpenAI, ou se tape au clavier.
// Référence : MDN, SpeechRecognition.processLocally, available() et install().

const LANG = "fr-FR";

type Availability = "available" | "downloadable" | "downloading" | "unavailable";
export type LocalSpeechSupport = Availability | "unsupported" | "checking";

type RecognitionOptions = { langs: string[]; processLocally: boolean };
type RecognitionResultList = ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
type RecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { resultIndex: number; results: RecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = {
  new (): RecognitionInstance;
  available?: (options: RecognitionOptions) => Promise<Availability>;
  install?: (options: RecognitionOptions) => Promise<boolean>;
};

function recognitionClass(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  // Sans available(), le navigateur ne sait pas garantir la reconnaissance sur l'appareil.
  return Recognition && typeof Recognition.available === "function" ? Recognition : null;
}

const OPTIONS: RecognitionOptions = { langs: [LANG], processLocally: true };

function errorText(code: string) {
  switch (code) {
    case "not-allowed":
      return "Le micro est bloqué. Autorisez-le dans la barre d'adresse du navigateur, puis réessayez.";
    case "audio-capture":
      return "Aucun micro détecté. Branchez un micro, puis réessayez.";
    case "service-not-allowed":
    case "language-not-supported":
      return "La reconnaissance vocale en français n'est pas installée sur cet ordinateur.";
    case "no-speech":
      return "Aucune parole entendue. Parlez plus près du micro, puis réessayez.";
    case "network":
      return "La reconnaissance vocale a échoué. Tapez la consigne au clavier.";
    default:
      return "La reconnaissance vocale s'est interrompue. Réessayez, ou tapez la consigne.";
  }
}

export function useLocalSpeech({
  maxSeconds,
  onFinished,
  onError,
}: {
  maxSeconds: number;
  // Texte reconnu (définitif) à la fin de la dictée.
  onFinished: (text: string) => void;
  onError: (message: string) => void;
}) {
  const [support, setSupport] = useState<LocalSpeechSupport>("checking");
  const [listening, setListening] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [interim, setInterim] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const recognition = useRef<RecognitionInstance | null>(null);
  const finalText = useRef("");
  const failed = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const callbacks = useRef({ onFinished, onError });
  callbacks.current = { onFinished, onError };

  const refresh = useCallback(async () => {
    const Recognition = recognitionClass();
    if (!Recognition?.available) {
      setSupport("unsupported");
      return;
    }
    try {
      setSupport(await Recognition.available(OPTIONS));
    } catch {
      setSupport("unsupported");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const clearTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  // Téléchargement du pack de langue, une seule fois : doit suivre un clic de l'utilisateur.
  const install = useCallback(async () => {
    const Recognition = recognitionClass();
    if (!Recognition?.install) return;
    setInstalling(true);
    try {
      const ok = await Recognition.install(OPTIONS);
      if (!ok) {
        callbacks.current.onError(
          "L'installation de la reconnaissance vocale a échoué. Tapez la consigne au clavier.",
        );
      }
    } catch {
      callbacks.current.onError(
        "Le navigateur a refusé l'installation de la reconnaissance vocale. Tapez la consigne au clavier.",
      );
    } finally {
      setInstalling(false);
      await refresh();
    }
  }, [refresh]);

  const start = useCallback(() => {
    const Recognition = recognitionClass();
    if (!Recognition || recognition.current) return;
    const r = new Recognition();
    r.lang = LANG;
    r.continuous = true;
    r.interimResults = true;
    r.processLocally = true; // jamais de reconnaissance sur un serveur
    finalText.current = "";
    failed.current = false;
    setInterim("");
    setElapsed(0);
    r.onresult = (event) => {
      let pending = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]!;
        if (result.isFinal) finalText.current += `${result[0].transcript} `;
        else pending += result[0].transcript;
      }
      setInterim(`${finalText.current}${pending}`.trim());
    };
    r.onerror = (event) => {
      // « aborted » : arrêt demandé (fermeture de la fenêtre), sans message.
      if (event.error === "aborted") return;
      failed.current = true;
      callbacks.current.onError(errorText(event.error));
    };
    r.onend = () => {
      clearTimer();
      recognition.current = null;
      setListening(false);
      setInterim("");
      const text = finalText.current.trim();
      if (!failed.current && text) callbacks.current.onFinished(text);
      else if (!failed.current) callbacks.current.onError(errorText("no-speech"));
    };
    recognition.current = r;
    try {
      r.start();
    } catch {
      recognition.current = null;
      callbacks.current.onError(errorText(""));
      return;
    }
    setListening(true);
    const startedAt = Date.now();
    timer.current = setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      setElapsed(seconds);
      if (seconds >= maxSeconds) recognition.current?.stop();
    }, 250);
  }, [maxSeconds]);

  const stop = useCallback(() => recognition.current?.stop(), []);

  // Abandon (fenêtre fermée) : rien n'est transmis.
  const cancel = useCallback(() => {
    const r = recognition.current;
    if (!r) return;
    failed.current = true;
    r.abort();
  }, []);

  useEffect(
    () => () => {
      clearTimer();
      recognition.current?.abort();
    },
    [],
  );

  return { support, listening, installing, interim, elapsed, install, start, stop, cancel };
}
