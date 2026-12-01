import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { reanalyzeCandidate } from "@/functions/candidates";
import type { ReanalysisTarget } from "@/lib/instruction-schema";

// Réanalyse des CV d'une campagne après un changement de critères, 3 CV à la fois (l'IA répond en
// 10 à 20 secondes par CV). Un CV garde sa place et son analyse précédente tant que la nouvelle n'a pas réussi.

const PARALLEL = 3;

function estimate(count: number) {
  const seconds = Math.ceil(count / PARALLEL) * 20;
  if (seconds < 60) return `environ ${seconds} secondes`;
  const minutes = Math.round(seconds / 60);
  return `environ ${minutes} minute${minutes > 1 ? "s" : ""}`;
}

type Failure = ReanalysisTarget & { message: string };
type Outcome = { updated: number; skipped: number; failures: Failure[] };

export function ReanalysisPanel({
  targets,
  dismissLabel,
  onDismiss,
  onBusyChange,
  onFinished,
}: {
  targets: ReanalysisTarget[];
  dismissLabel: string;
  onDismiss: () => void;
  onBusyChange: (busy: boolean) => void;
  // Rechargement de la page une fois la réanalyse terminée.
  onFinished: (updated: number) => Promise<void>;
}) {
  const [running, setRunning] = useState<{ total: number; done: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopRequested = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopRequested.current = true; // les CV en cours se terminent côté serveur
    };
  }, []);

  async function run(list: ReanalysisTarget[]) {
    stopRequested.current = false;
    setStopping(false);
    setOutcome(null);
    setRunning({ total: list.length, done: 0 });
    onBusyChange(true);
    const queue = [...list];
    const failures: Failure[] = [];
    let done = 0;
    let updated = 0;
    const worker = async () => {
      while (!stopRequested.current) {
        const target = queue.shift();
        if (!target) return;
        try {
          await reanalyzeCandidate({ data: { id: target.id } });
          updated++;
        } catch (error) {
          const message =
            error instanceof Error && error.message ? error.message : "Erreur inconnue.";
          failures.push({ ...target, message });
        }
        done++;
        if (alive.current) setRunning({ total: list.length, done });
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, list.length) }, worker));
    if (!alive.current) return;
    setRunning(null);
    setOutcome({ updated, skipped: queue.length, failures });
    onBusyChange(false);
    await onFinished(updated);
  }

  const summary = running
    ? `${running.done} / ${running.total} CV réanalysé${running.total > 1 ? "s" : ""}…`
    : outcome
      ? [
          `Réanalyse terminée : ${outcome.updated} CV mis à jour.`,
          outcome.skipped > 0
            ? `${outcome.skipped} CV non traité${outcome.skipped > 1 ? "s" : ""} (arrêt demandé).`
            : "",
        ]
          .filter(Boolean)
          .join(" ")
      : "";

  return (
    <div className="space-y-4">
      {!running && !outcome && (
        <>
          <p className="text-sm">
            L'IA va relire{" "}
            {targets.length > 1 ? `les ${targets.length} CV déjà analysés` : "le CV déjà analysé"}{" "}
            avec les critères actuels ({estimate(targets.length)}). Les synthèses et guides
            d'entretien seront régénérés ; les étapes et les notes sont conservées. Pendant
            l'opération, chaque CV garde sa place dans le classement.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => void run(targets)}>
              Réanalyser {targets.length > 1 ? `les ${targets.length} CV` : "le CV"}
            </Button>
            <Button type="button" variant="outline" onClick={onDismiss}>
              {dismissLabel}
            </Button>
          </div>
        </>
      )}

      {running && (
        <>
          <Progress
            value={Math.round((running.done / running.total) * 100)}
            aria-label="Avancement de la réanalyse"
          />
          <Button
            type="button"
            variant="outline"
            disabled={stopping}
            onClick={() => {
              stopRequested.current = true;
              setStopping(true);
            }}
          >
            {stopping ? "Arrêt après les CV en cours…" : "Arrêter après les CV en cours"}
          </Button>
        </>
      )}

      <p role="status" aria-live="polite" className="text-sm font-medium">
        {summary}
      </p>

      {outcome && (
        <>
          {outcome.failures.length > 0 && (
            <div className="rounded-md bg-warning/20 p-3 text-sm text-warning-foreground">
              <p className="font-medium">
                {outcome.failures.length > 1
                  ? "Ces CV n'ont pas pu être réanalysés ; ils gardent leur analyse précédente :"
                  : "Ce CV n'a pas pu être réanalysé ; il garde son analyse précédente :"}
              </p>
              <ul className="mt-1 space-y-1">
                {outcome.failures.map((f) => (
                  <li key={f.id}>
                    <span className="font-mono">{f.code}</span> : {f.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            {outcome.failures.length > 0 && (
              <Button type="button" onClick={() => void run(outcome.failures)}>
                Réessayer ({outcome.failures.length} CV)
              </Button>
            )}
            <Button
              type="button"
              variant={outcome.failures.length > 0 ? "outline" : "default"}
              onClick={onDismiss}
            >
              Fermer
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// Bouton permanent de la page campagne (en haut à droite), utile aussi après une modification
// faite à la main.
export function ReanalyzeDialog({
  targets,
  onFinished,
}: {
  targets: ReanalysisTarget[];
  onFinished: (updated: number) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !busy) setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={targets.length === 0}>
          <RefreshCw aria-hidden />
          Réanalyser les CV
        </Button>
      </DialogTrigger>
      <DialogContent
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Réanalyser les CV</DialogTitle>
          <DialogDescription>
            Quand les critères changent, le classement n'en tient compte qu'une fois les CV relus
            par l'IA.
          </DialogDescription>
        </DialogHeader>
        <ReanalysisPanel
          targets={targets}
          dismissLabel="Annuler"
          onDismiss={() => setOpen(false)}
          onBusyChange={setBusy}
          onFinished={onFinished}
        />
      </DialogContent>
    </Dialog>
  );
}
