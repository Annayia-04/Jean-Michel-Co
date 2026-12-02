import { isLocalUrl } from "../lib/settings-schema";
import { ollamaNetworkMessage, ollamaStatusMessage } from "./llm";

// Téléchargement d'un modèle dans Ollama, depuis l'application.
//
// Ollama expose `POST /api/pull` en NDJSON : une ligne JSON par étape (« pulling manifest »,
// « downloading », « verifying sha256 digest », « success »). Les lignes « downloading » portent
// un `digest`, un `total` et un `completed` : un modèle est fait de plusieurs couches, la
// progression réelle est donc la somme des octets reçus sur la somme des octets annoncés.
// On n'envoie au navigateur qu'un pourcentage déjà calculé et un libellé en français.

export type ModelProgress = {
  // Libellé prêt à afficher.
  status: string;
  // 0 à 100. Reste à la dernière valeur connue pendant les étapes sans octets.
  percent: number;
  // Octets reçus et annoncés, quand ils sont connus.
  completed?: number;
  total?: number;
  // Dernier événement : le modèle est installé.
  done?: boolean;
};

const STATUS_LABELS: Record<string, string> = {
  "pulling manifest": "Lecture du manifeste",
  "pulling": "Téléchargement du modèle",
  "downloading": "Téléchargement du modèle",
  "verifying sha256 digest": "Vérification de l'intégrité",
  "writing manifest": "Enregistrement",
  "removing any unused layers": "Nettoyage des anciennes couches",
  success: "Modèle installé",
};

export function labelFor(status: string) {
  return STATUS_LABELS[status] ?? status;
}

type Ligne = {
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
  error?: string;
};

// Tire `model` dans l'Ollama local. `onProgress` est appelé à chaque étape ; la promesse échoue
// avec un message français prêt à afficher.
export async function pullModel(
  url: string,
  model: string,
  onProgress: (progression: ModelProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!isLocalUrl(url)) throw new Error("Ollama doit tourner sur cet ordinateur (adresse locale).");

  let response: Response;
  try {
    response = await fetch(new URL("/api/pull", url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: true }),
      // Le téléchargement d'un modèle peut durer plusieurs minutes ; `fetch` n'attend que les
      // en-têtes ici, le corps arrive en flux.
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    throw new Error(ollamaNetworkMessage(error, url));
  }

  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(ollamaStatusMessage(response.status, data.error, model));
  }

  // Progression par couche : digest → octets reçus / annoncés.
  const couches = new Map<string, { total: number; completed: number }>();
  let percent = 0;

  const avancer = (ligne: Ligne) => {
    if (ligne.error) throw new Error(`Ollama a interrompu le téléchargement (${ligne.error}).`);
    if (ligne.digest && typeof ligne.total === "number" && ligne.total > 0) {
      couches.set(ligne.digest, {
        total: ligne.total,
        completed: Math.min(ligne.completed ?? 0, ligne.total),
      });
    }
    let total = 0;
    let completed = 0;
    for (const c of couches.values()) {
      total += c.total;
      completed += c.completed;
    }
    if (total > 0) percent = Math.min(100, Math.round((completed / total) * 100));
    const fini = ligne.status === "success";
    if (fini) percent = 100;
    onProgress({
      status: labelFor(ligne.status ?? ""),
      percent,
      ...(total > 0 ? { completed, total } : {}),
      ...(fini ? { done: true } : {}),
    });
  };

  const decodeur = new TextDecoder();
  const lecteur = response.body.getReader();
  let tampon = "";
  for (;;) {
    const { value, done } = await lecteur.read();
    if (done) break;
    tampon += decodeur.decode(value, { stream: true });
    const lignes = tampon.split("\n");
    // La dernière entrée est un morceau incomplet : on la garde pour le tour suivant.
    tampon = lignes.pop() ?? "";
    for (const ligne of lignes) {
      if (!ligne.trim()) continue;
      avancer(JSON.parse(ligne) as Ligne);
    }
  }
  if (tampon.trim()) avancer(JSON.parse(tampon) as Ligne);
}
