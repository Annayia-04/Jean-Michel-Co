import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ReanalysisPanel } from "@/components/CampaignReanalysis";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { applyInstructionChanges } from "@/functions/campaigns";
import { proposeInstructionChanges, transcribeInstruction } from "@/functions/instructions";
import { useLocalSpeech } from "@/hooks/use-local-speech";
import { dictationUnavailableReason, useVoiceRecorder } from "@/hooks/use-voice-recorder";
import { profilesLabel } from "@/lib/campaign-schema";
import {
  INSTRUCTION_MAX_LENGTH,
  MAX_DICTATION_SECONDS,
  describeChange,
  describeWeights,
  type ApplyInstructionInput,
  type InstructionProposal,
  type ReanalysisTarget,
} from "@/lib/instruction-schema";

// Consigne vocale : la recruteuse dicte (ou tape) ce qu'elle recherche, l'IA propose des changements
// de critères, de pondération et de nombre de profils, appliqués seulement après sa validation.

function errorMessage(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : "L'opération a échoué. Réessayez dans un instant.";
}

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function proposalKeys(p: InstructionProposal) {
  return [
    ...p.changes.map((c) => c.key),
    ...(p.weights ? ["weights"] : []),
    ...(p.shortlistSize ? ["shortlist"] : []),
  ];
}

export function VoiceInstructionDialog({
  campaignId,
  onRefresh,
}: {
  campaignId: string;
  // Rechargement des données de la page, avec un message de confirmation facultatif.
  onRefresh: (message?: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  // Fermeture bloquée pendant l'application des changements et la réanalyse.
  const [locked, setLocked] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !locked) setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="mt-4 w-full">
          <Mic aria-hidden />
          Dicter une consigne
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[85vh] max-w-2xl overflow-y-auto"
        onEscapeKeyDown={(e) => {
          if (locked) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (locked) e.preventDefault();
        }}
      >
        <InstructionFlow
          open={open}
          campaignId={campaignId}
          onRefresh={onRefresh}
          onLockChange={setLocked}
          onClose={() => {
            setLocked(false);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function InstructionFlow({
  open,
  campaignId,
  onRefresh,
  onLockChange,
  onClose,
}: {
  open: boolean;
  campaignId: string;
  onRefresh: (message?: string) => Promise<void>;
  onLockChange: (locked: boolean) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const textRef = useRef("");
  const [proposal, setProposal] = useState<InstructionProposal | null>(null);
  const [proposedFor, setProposedFor] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"transcription" | "proposition" | "application" | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<ReanalysisTarget[] | null>(null);
  const [unavailable] = useState(dictationUnavailableReason);
  const request = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const stepTitle = useRef<HTMLHeadingElement>(null);

  const recorder = useVoiceRecorder({
    onRecorded: (file) => void transcribe(file),
    onError: (message) => {
      setStatus("");
      setError(message);
    },
  });
  // Reconnaissance sur cet ordinateur quand le navigateur la propose (rien n'est envoyé) ;
  // sinon, enregistrement transcrit par OpenAI comme avant.
  const local = useLocalSpeech({
    maxSeconds: MAX_DICTATION_SECONDS,
    onFinished: (heard) => void addHeard(heard),
    onError: (message) => {
      setStatus("");
      setError(message);
    },
  });
  const useLocal = local.support === "available";
  const canInstallLocal = local.support === "downloadable" || local.support === "downloading";
  const recording = recorder.status === "recording" || local.listening;

  // Fenêtre fermée (sans attendre la fin de l'animation de fermeture) : l'enregistrement est
  // abandonné, le micro libéré et les réponses encore attendues sont ignorées.
  const { cancel } = recorder;
  const { cancel: cancelLocal } = local;
  useEffect(() => {
    const abandon = () => {
      cancel();
      cancelLocal();
      request.current++;
      controller.current?.abort();
      setBusy((b) => (b === "application" ? b : null));
    };
    if (!open) abandon();
    return abandon;
  }, [open, cancel, cancelLocal]);

  useEffect(() => {
    if (recording) {
      setError(null);
      setStatus("Enregistrement en cours. Cliquez sur « Arrêter » quand vous avez terminé.");
    }
  }, [recording]);

  const elapsed = local.listening ? local.elapsed : recorder.elapsed;
  useEffect(() => {
    if (recording && elapsed === MAX_DICTATION_SECONDS - 15) {
      setStatus("Il reste 15 secondes d'enregistrement.");
    }
  }, [recording, elapsed]);

  useEffect(() => {
    if (targets) stepTitle.current?.focus();
  }, [targets]);

  function updateText(value: string) {
    textRef.current = value;
    setText(value);
  }

  // Une seule demande à la fois : la précédente est annulée et sa réponse ignorée.
  function begin() {
    controller.current?.abort();
    controller.current = new AbortController();
    return { id: ++request.current, signal: controller.current.signal };
  }

  async function transcribe(file: File) {
    const { id, signal } = begin();
    setError(null);
    setBusy("transcription");
    setStatus("Transcription de l'enregistrement…");
    let heard: string;
    try {
      const form = new FormData();
      form.set("campaignId", campaignId);
      form.append("audio", file);
      heard = (await transcribeInstruction({ data: form, signal })).text;
    } catch (e) {
      if (id !== request.current) return;
      setBusy(null);
      setStatus("");
      setError(errorMessage(e));
      return;
    }
    if (id !== request.current) return;
    setBusy(null);
    await addHeard(heard);
  }

  // Une nouvelle dictée complète la consigne déjà écrite, puis l'IA propose les réglages.
  async function addHeard(heard: string) {
    const previous = textRef.current.trim();
    const next = (previous ? `${previous} ${heard}` : heard).slice(0, INSTRUCTION_MAX_LENGTH);
    updateText(next);
    await propose(next);
  }

  async function propose(value: string) {
    const instruction = value.trim();
    if (instruction.length < 3) {
      setError("La consigne est vide.");
      return;
    }
    const { id, signal } = begin();
    setError(null);
    setBusy("proposition");
    setStatus("Analyse de la consigne (de quelques secondes à une minute)…");
    try {
      const result = await proposeInstructionChanges({
        data: { campaignId, text: instruction },
        signal,
      });
      if (id !== request.current) return;
      const keys = proposalKeys(result);
      setProposal(result);
      setProposedFor(instruction);
      setSelected(new Set(keys));
      setStatus(
        keys.length === 0
          ? "Aucun changement proposé."
          : `${plural(keys.length, "changement")} proposé${keys.length > 1 ? "s" : ""}.`,
      );
    } catch (e) {
      if (id !== request.current) return;
      setStatus("");
      setError(errorMessage(e));
    } finally {
      if (id === request.current) setBusy(null);
    }
  }

  async function apply() {
    if (!proposal) return;
    const payload: ApplyInstructionInput = {
      campaignId,
      changes: proposal.changes
        .filter((c) => selected.has(c.key))
        .map((c) =>
          c.action === "ajouter"
            ? { action: "ajouter" as const, ...c.after }
            : c.action === "modifier"
              ? { action: "modifier" as const, id: c.id, ...c.after }
              : { action: "supprimer" as const, id: c.id },
        ),
      weights: proposal.weights && selected.has("weights") ? proposal.weights.after : null,
      shortlistSize:
        proposal.shortlistSize && selected.has("shortlist") ? proposal.shortlistSize.after : null,
    };
    setError(null);
    setBusy("application");
    setStatus("Application des changements…");
    onLockChange(true);
    try {
      const result = await applyInstructionChanges({ data: payload });
      if (result.criteriaChanged && result.toReanalyze.length > 0) {
        await onRefresh();
        setStatus("");
        setTargets(result.toReanalyze);
      } else {
        onLockChange(false);
        await onRefresh("Réglages appliqués : le classement est à jour.");
        onClose();
      }
    } catch (e) {
      setStatus("");
      setError(errorMessage(e));
    } finally {
      setBusy(null);
      onLockChange(false);
    }
  }

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  if (targets) {
    return (
      <>
        <DialogHeader>
          <DialogTitle
            ref={stepTitle}
            tabIndex={-1}
            className="font-display text-2xl focus:outline-none"
          >
            Réglages appliqués
          </DialogTitle>
          <DialogDescription>
            La pondération compte déjà dans le classement. Pour que les critères comptent aussi,
            l'IA doit relire les CV déjà analysés.
          </DialogDescription>
        </DialogHeader>
        <ReanalysisPanel
          targets={targets}
          dismissLabel="Plus tard"
          onDismiss={onClose}
          onBusyChange={onLockChange}
          onFinished={(updated) => onRefresh(updated > 0 ? "Classement mis à jour." : undefined)}
        />
      </>
    );
  }

  const chosen = proposal ? proposalKeys(proposal).filter((k) => selected.has(k)).length : 0;
  const edited = proposal !== null && text.trim() !== proposedFor;
  const optionClass =
    "flex items-start gap-3 rounded-md border border-border p-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display text-2xl">Consigne vocale</DialogTitle>
        <DialogDescription>
          Dites ce que vous recherchez pour ce poste. L'outil propose les réglages correspondants,
          qui ne s'appliquent qu'après votre validation.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        {canInstallLocal && !recording && (
          <div className="space-y-2 rounded-md border border-dashed border-border p-3 text-sm">
            <p>
              Ce navigateur peut reconnaître la voix directement sur cet ordinateur, sans rien
              envoyer. Il faut d'abord installer le français (une seule fois).
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={local.installing || local.support === "downloading" || busy !== null}
              onClick={() => void local.install()}
            >
              {local.installing || local.support === "downloading"
                ? "Installation en cours…"
                : "Installer la reconnaissance vocale sur cet ordinateur"}
            </Button>
          </div>
        )}
        {useLocal ? (
          <div className="flex flex-wrap items-center gap-4">
            <Button
              type="button"
              variant={recording ? "destructive" : "default"}
              disabled={busy !== null}
              onClick={() => (local.listening ? local.stop() : local.start())}
            >
              {recording ? <Square aria-hidden /> : <Mic aria-hidden />}
              {recording ? "Arrêter" : text.trim() ? "Dicter la suite" : "Enregistrer"}
            </Button>
            {recording && (
              <div className="flex items-center gap-3 text-sm" aria-hidden>
                <span className="h-2.5 w-2.5 rounded-full bg-destructive motion-safe:animate-pulse" />
                <span className="tabular-nums">
                  {formatDuration(local.elapsed)} / {formatDuration(MAX_DICTATION_SECONDS)}
                </span>
              </div>
            )}
          </div>
        ) : unavailable ? (
          <p className="rounded-md bg-accent p-3 text-sm text-accent-foreground">{unavailable}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <Button
              type="button"
              variant={recording ? "destructive" : canInstallLocal ? "outline" : "default"}
              disabled={busy !== null || recorder.status === "starting" || local.installing}
              onClick={() => (recording ? recorder.stop() : void recorder.start())}
            >
              {recording ? <Square aria-hidden /> : <Mic aria-hidden />}
              {recording
                ? "Arrêter"
                : recorder.status === "starting"
                  ? "Activation du micro…"
                  : canInstallLocal
                    ? "Enregistrer avec OpenAI"
                    : text.trim()
                      ? "Dicter la suite"
                      : "Enregistrer"}
            </Button>
            {recording && (
              <div className="flex items-center gap-3 text-sm" aria-hidden>
                <span className="h-2.5 w-2.5 rounded-full bg-destructive motion-safe:animate-pulse" />
                <span className="tabular-nums">
                  {formatDuration(recorder.elapsed)} / {formatDuration(MAX_DICTATION_SECONDS)}
                </span>
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${Math.round(recorder.level * 100)}%` }}
                  />
                </span>
              </div>
            )}
          </div>
        )}
        {local.listening && local.interim && (
          <p className="rounded-md bg-muted p-3 text-sm italic" aria-hidden>
            {local.interim}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Par exemple : « Le Bac+2 reste obligatoire, je veux au moins deux ans d'expérience en
          administration des ventes, et la relation client compte plus que les diplômes. »
        </p>
      </div>

      <div className="space-y-2">
        <label htmlFor="consigne" className="block text-sm font-medium">
          Consigne {text ? "(vous pouvez la corriger)" : "(dictée ou tapée)"}
        </label>
        <textarea
          id="consigne"
          value={text}
          onChange={(e) => updateText(e.target.value)}
          maxLength={INSTRUCTION_MAX_LENGTH}
          rows={4}
          disabled={recording || busy === "transcription"}
          placeholder="Dictez ou tapez votre consigne…"
          aria-describedby="consigne-aide"
          className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
        />
        <p id="consigne-aide" className="text-xs text-muted-foreground">
          {useLocal
            ? "Votre voix est reconnue sur cet ordinateur : rien n'est envoyé. Ne citez aucun candidat."
            : "Votre voix est transcrite par OpenAI ; l'outil ne conserve pas l'enregistrement. Ne citez aucun candidat."}
        </p>
        {(proposal === null || edited) && (
          <Button
            type="button"
            variant={proposal ? "outline" : "default"}
            disabled={busy !== null || recording || text.trim().length < 3}
            onClick={() => void propose(text)}
          >
            {busy === "proposition"
              ? "Analyse de la consigne…"
              : proposal
                ? "Mettre à jour les propositions"
                : "Proposer les réglages"}
          </Button>
        )}
      </div>

      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {status}
      </p>
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {proposal && (
        <section
          aria-labelledby="propositions-titre"
          className="space-y-4 border-t border-border pt-4"
        >
          <h3 id="propositions-titre" className="font-display text-xl font-semibold">
            Ce que j'ai compris
          </h3>
          <p className="text-sm">{proposal.summary}</p>

          {proposalKeys(proposal).length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              Aucun changement à proposer. Précisez la consigne, puis cliquez sur « Mettre à jour
              les propositions ».
            </p>
          ) : (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">
                Changements proposés : décochez ceux que vous ne voulez pas
              </legend>
              {proposal.changes.map((c) => {
                const d = describeChange(c);
                return (
                  <label key={c.key} className={optionClass}>
                    <input
                      type="checkbox"
                      checked={selected.has(c.key)}
                      onChange={() => toggle(c.key)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">{d.title}</span>
                      {d.details.map((line, i) => (
                        <span key={i} className="block text-muted-foreground">
                          {line}
                        </span>
                      ))}
                      {c.reason && (
                        <span className="mt-1 block text-xs italic text-muted-foreground">
                          {c.reason}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
              {proposal.weights && (
                <label className={optionClass}>
                  <input
                    type="checkbox"
                    checked={selected.has("weights")}
                    onChange={() => toggle("weights")}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">Modifier la pondération</span>
                    <span className="block text-muted-foreground">
                      {describeWeights(proposal.weights.before, proposal.weights.after)}
                    </span>
                  </span>
                </label>
              )}
              {proposal.shortlistSize && (
                <label className={optionClass}>
                  <input
                    type="checkbox"
                    checked={selected.has("shortlist")}
                    onChange={() => toggle("shortlist")}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">
                      Faire ressortir {profilesLabel(proposal.shortlistSize.after)}
                    </span>
                    <span className="block text-muted-foreground">
                      Au lieu de {proposal.shortlistSize.before}.
                    </span>
                  </span>
                </label>
              )}
            </fieldset>
          )}

          {proposal.ignored.length > 0 && (
            <div className="rounded-md bg-warning/20 p-3 text-sm text-warning-foreground">
              <p className="font-medium">Non retenu</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {proposal.ignored.map((item, i) => (
                  <li key={i}>
                    {item.instruction && <>{item.instruction} : </>}
                    {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {proposalKeys(proposal).length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                disabled={busy !== null || recording || chosen === 0}
                onClick={() => void apply()}
              >
                {busy === "application"
                  ? "Application…"
                  : `Appliquer ${chosen > 1 ? `les ${chosen} changements` : chosen === 1 ? "le changement" : "les changements"}`}
              </Button>
              {edited && (
                <span className="text-xs text-muted-foreground">
                  La consigne a changé depuis ces propositions.
                </span>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
