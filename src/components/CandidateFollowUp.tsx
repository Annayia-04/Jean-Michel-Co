import { useRouter } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useState } from "react";
import { toast } from "sonner";
import { addCandidateNote, setCandidateStage } from "@/functions/candidates";
import {
  NOTE_MAX_LENGTH,
  candidateStages,
  describeEvent,
  eventText,
  stageLabels,
  type CandidateStage,
  type EventDetails,
  type EventType,
} from "@/lib/pipeline";

export type FollowUpEvent = {
  id: string;
  createdAt: Date;
  type: EventType;
  details: EventDetails;
  actorName: string | null;
};

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "L'enregistrement a échoué.";
}

// Étape du recrutement, modifiable en un clic ; chaque changement s'inscrit dans l'historique.
export function StageControl({
  candidateId,
  stage,
}: {
  candidateId: string;
  stage: CandidateStage | null;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState<CandidateStage | null>(null);

  return (
    <fieldset className="flex flex-wrap gap-2" disabled={saving !== null}>
      <legend className="mb-2 text-sm text-muted-foreground">Étape du recrutement</legend>
      {candidateStages.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={stage === s}
          onClick={async () => {
            if (stage === s) return;
            setSaving(s);
            try {
              await setCandidateStage({ data: { id: candidateId, stage: s } });
              await router.invalidate();
              toast.success(`Étape : ${stageLabels[s]}.`);
            } catch (error) {
              toast.error(errorMessage(error));
            } finally {
              setSaving(null);
            }
          }}
          className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-60 ${
            stage === s
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border hover:bg-secondary"
          }`}
        >
          {saving === s ? "…" : stageLabels[s]}
        </button>
      ))}
    </fieldset>
  );
}

export function NoteForm({ candidateId }: { candidateId: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"commentaire" | "note_entretien">("commentaire");
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="rounded-lg border border-border bg-card p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim()) return;
        setSaving(true);
        try {
          await addCandidateNote({ data: { id: candidateId, kind, text } });
          setText("");
          await router.invalidate();
          toast.success(
            kind === "commentaire" ? "Commentaire ajouté." : "Note d'entretien ajoutée.",
          );
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setSaving(false);
        }
      }}
    >
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">Type de note</legend>
        {(
          [
            ["commentaire", "Commentaire"],
            ["note_entretien", "Note d'entretien"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex items-center gap-2">
            <input
              type="radio"
              name="note-kind"
              value={value}
              checked={kind === value}
              onChange={() => setKind(value)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <label htmlFor="note-text" className="sr-only">
        Texte de la note
      </label>
      <textarea
        id="note-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={NOTE_MAX_LENGTH}
        rows={3}
        placeholder={
          kind === "commentaire"
            ? "Ex. : appelée le 3 octobre, disponible à partir de novembre."
            : "Ex. : à l'aise sur la mise en situation « parent mécontent », bonne écoute."
        }
        className="mt-3 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
      <div className="mt-2 flex items-center justify-between gap-4">
        <span className="text-xs text-muted-foreground tabular-nums">
          {text.length} / {NOTE_MAX_LENGTH}
        </span>
        <button
          type="submit"
          disabled={saving || !text.trim()}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? "Enregistrement…" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}

export function Timeline({ events }: { events: FollowUpEvent[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucun événement pour l'instant.</p>;
  }
  return (
    <ol className="space-y-0">
      {events.map((e) => {
        const text = eventText(e.details);
        const isNote = e.type === "commentaire" || e.type === "note_entretien";
        return (
          <li
            key={e.id}
            className="grid grid-cols-[7.5rem_1fr] gap-4 border-b border-border py-3 text-sm"
          >
            <time
              dateTime={new Date(e.createdAt).toISOString()}
              className="text-muted-foreground tabular-nums"
            >
              {format(e.createdAt, "d MMM yyyy", { locale: fr })}
              <span className="block text-xs">{format(e.createdAt, "HH:mm")}</span>
            </time>
            <div className="min-w-0">
              <p>
                <span className={isNote ? "font-medium" : ""}>
                  {describeEvent(e.type, e.details)}
                </span>
                <span className="text-muted-foreground"> · {e.actorName ?? "Compte supprimé"}</span>
              </p>
              {text && (
                <p className="mt-1 whitespace-pre-line rounded-md bg-secondary px-3 py-2 break-words">
                  {text}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
