import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { MAX_AXES, newAxisId, type ScoreAxis } from "@/lib/scoring";

// Éditeur des axes de score : un curseur de pondération par axe, ajout, modification, retrait.
// Sert pour une campagne et pour les axes par défaut des Paramètres.

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "L'enregistrement a échoué.";
}

const fieldClass =
  "flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

// Fenêtre de saisie d'un axe (nom affiché et ce que l'IA doit évaluer).
function AxisDialog({
  title,
  initial,
  trigger,
  onSubmit,
}: {
  title: string;
  initial: { label: string; description: string };
  trigger: ReactNode;
  onSubmit: (value: { label: string; description: string }) => string | null;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(initial.label);
  const [description, setDescription] = useState(initial.description);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const value = { label: label.trim(), description: description.trim() };
    if (value.label.length < 2) return setError("Donnez un nom à l'axe.");
    const problem = onSubmit(value);
    if (problem) return setError(problem);
    setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setLabel(initial.label);
          setDescription(initial.description);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
          <DialogDescription>
            L'IA note chaque CV sur 100 pour cet axe ; le score suit la pondération que vous lui
            donnez. N'utilisez jamais un critère discriminatoire (âge, situation de famille, lieu de
            résidence…).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="axis-label" className="block text-sm font-medium">
              Nom de l'axe
            </label>
            <Input
              id="axis-label"
              value={label}
              maxLength={60}
              placeholder="Motivation"
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="axis-description" className="block text-sm font-medium">
              Ce que l'IA doit évaluer dans le CV
            </label>
            <textarea
              id="axis-description"
              rows={3}
              maxLength={300}
              value={description}
              placeholder="Sensibilité pour la communication visuelle, maîtrise d'un logiciel de devis, aisance au téléphone…"
              onChange={(e) => setDescription(e.target.value)}
              className={fieldClass}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" onClick={submit}>
            Valider
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AxesEditor({
  initial,
  description,
  onSave,
}: {
  initial: ScoreAxis[];
  description: string;
  onSave: (axes: ScoreAxis[]) => Promise<void>;
}) {
  // Réinitialisé via la prop `key` quand les axes enregistrés changent.
  const [axes, setAxes] = useState(initial);
  const [saving, setSaving] = useState(false);
  const total = axes.reduce((sum, a) => sum + a.weight, 0);
  const dirty = JSON.stringify(axes) !== JSON.stringify(initial);

  const sameName = (label: string, except?: string) =>
    axes.some((a) => a.id !== except && a.label.toLowerCase() === label.toLowerCase());

  function update(id: string, patch: Partial<ScoreAxis>) {
    setAxes((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  async function save() {
    setSaving(true);
    try {
      await onSave(axes);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-xl font-semibold">Pondération des points</h2>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      <div className="mt-4 space-y-5 text-sm">
        {axes.map((a) => (
          <div key={a.id}>
            <div className="flex justify-between gap-3">
              <span className="font-medium">{a.label}</span>
              <span className="tabular-nums font-medium">{a.weight} %</span>
            </div>
            <Slider
              thumbLabel={`Pondération ${a.label}`}
              className="mt-2"
              min={0}
              max={100}
              step={5}
              value={[a.weight]}
              onValueChange={([v]) => update(a.id, { weight: v ?? 0 })}
            />
            <div className="mt-2 flex gap-3 text-xs">
              <AxisDialog
                title="Modifier l'axe"
                initial={{ label: a.label, description: a.description }}
                onSubmit={(value) => {
                  if (sameName(value.label, a.id)) return "Un autre axe porte déjà ce nom.";
                  update(a.id, value);
                  return null;
                }}
                trigger={
                  <button type="button" className="font-medium text-primary hover:underline">
                    Modifier<span className="sr-only"> l'axe {a.label}</span>
                  </button>
                }
              />
              {axes.length > 1 && (
                <button
                  type="button"
                  className="font-medium text-muted-foreground hover:text-destructive hover:underline"
                  onClick={() => setAxes((list) => list.filter((x) => x.id !== a.id))}
                >
                  Retirer<span className="sr-only"> l'axe {a.label}</span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      {axes.length < MAX_AXES && (
        <AxisDialog
          title="Ajouter un axe"
          initial={{ label: "", description: "" }}
          onSubmit={(value) => {
            if (sameName(value.label)) return "Un axe porte déjà ce nom.";
            setAxes((list) => [...list, { id: newAxisId(), weight: 0, ...value }]);
            return null;
          }}
          trigger={
            <button type="button" className="mt-4 text-sm font-medium text-primary hover:underline">
              + Ajouter un axe
            </button>
          }
        />
      )}
      <p
        className={`mt-4 text-sm ${total === 100 ? "text-muted-foreground" : "font-medium text-destructive"}`}
        aria-live="polite"
      >
        Total : {total} %{total !== 100 && " — doit faire 100 %"}
      </p>
      {dirty && (
        <div className="mt-3 flex gap-3">
          <button
            type="button"
            disabled={total !== 100 || saving}
            onClick={() => void save()}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
          <button
            type="button"
            onClick={() => setAxes(initial)}
            className="text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            Annuler
          </button>
        </div>
      )}
    </div>
  );
}
