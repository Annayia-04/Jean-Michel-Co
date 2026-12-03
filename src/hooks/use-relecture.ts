import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { sasPreview } from "@/functions/sas";
import type { Kind } from "@/lib/pseudonymize";
import type { DocType, SasPreview } from "@/lib/sas";

// Relecture d'un document avant tout usage par l'IA : la même dans le Sas et dans l'assistant.
// Le serveur garde le texte d'origine ; chaque choix (décocher, masquer un oubli, changer de
// type) redemande l'aperçu, et le contrôle de fuite bloque la suite tant qu'un nom reste visible
// ou qu'un mot à vérifier n'est ni masqué ni confirmé « pas confidentiel ».

export const REVIEW_TARGET_S = 120;

export function duration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
}

const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

export type ManualChoice = { kind: Kind; value: string };

export function useRelecture(defaultType: DocType = "autre") {
  const [preview, setPreview] = useState<SasPreview | null>(null);
  const [keep, setKeep] = useState<string[]>([]);
  const [manual, setManual] = useState<ManualChoice[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [docType, setDocType] = useState<DocType>(defaultType);
  const [preuve, setPreuve] = useState<string | null>(null);
  const [reviewStart, setReviewStart] = useState(0);
  const [now, setNow] = useState(0);
  const ticket = useRef(0);
  const actif = preview !== null;

  // Chronomètre de la relecture (objectif : moins de 2 minutes).
  useEffect(() => {
    if (!actif) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [actif]);

  // Nouveau document à relire : choix remis à zéro, chronomètre lancé maintenant.
  function start(p: SasPreview, type?: DocType) {
    setPreview(p);
    setDocType(type ?? p.docType);
    setKeep([]);
    setManual([]);
    setDismissed([]);
    setPreuve(null);
    setReviewStart(Date.now());
    setNow(Date.now());
  }

  function clear() {
    setPreview(null);
    setKeep([]);
    setManual([]);
    setDismissed([]);
    setPreuve(null);
  }

  async function refresh(next: {
    keep?: string[];
    manual?: ManualChoice[];
    docType?: DocType;
    dismissed?: string[];
  }) {
    if (!preview) return;
    const k = next.keep ?? keep;
    const m = next.manual ?? manual;
    const d = next.docType ?? docType;
    const x = next.dismissed ?? dismissed;
    setKeep(k);
    setManual(m);
    setDocType(d);
    setDismissed(x);
    // Clics rapprochés : seule la réponse à la dernière demande est affichée.
    const t = ++ticket.current;
    try {
      const p = await sasPreview({
        data: { id: preview.id, keep: k, manual: m, docType: d, dismissed: x },
      });
      if (t === ticket.current) setPreview(p);
    } catch (e) {
      toast.error(errorText(e, "Mise à jour impossible."));
    }
  }

  function toggleGroup(originals: string[], masked: boolean) {
    void refresh({
      keep: masked ? keep.filter((k) => !originals.includes(k)) : [...keep, ...originals],
    });
  }

  function addTerm(value: string, kind: Kind) {
    const v = value.trim();
    if (v.length < 2) return;
    void refresh({ manual: [...manual, { kind, value: v }], keep: keep.filter((k) => k !== v) });
  }

  return {
    preview,
    keep,
    manual,
    docType,
    setDocType,
    dismissed,
    // « Pas confidentiel » : le serveur le sait aussi, sinon la validation serait refusée.
    dismiss: (w: string) => void refresh({ dismissed: [...dismissed, w] }),
    preuve,
    setPreuve,
    reviewStart,
    elapsed: Math.max(0, Math.round((now - reviewStart) / 1000)),
    suspects: (preview?.suspects ?? []).filter((s) => !dismissed.includes(s)),
    choices: preview ? { id: preview.id, keep, manual, docType, dismissed } : null,
    start,
    clear,
    refresh,
    toggleGroup,
    addTerm,
  };
}

export type Relecture = ReturnType<typeof useRelecture>;
