import { createFileRoute, useRouter } from "@tanstack/react-router";
import { addDays, format } from "date-fns";
import { fr } from "date-fns/locale";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { deleteCampaign, restoreCampaign } from "@/functions/campaigns";
import { deleteCandidate, restoreCandidate } from "@/functions/candidates";
import { emptyTrash, listTrash } from "@/functions/trash";
import { TRASH_DAYS, candidateCode } from "@/lib/candidate-types";

export const Route = createFileRoute("/corbeille")({
  loader: () => listTrash(),
  component: TrashPage,
});

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "L'opération a échoué.";
}

const day = (d: Date | null) => (d ? format(d, "d MMM yyyy", { locale: fr }) : "—");
const purgeDay = (d: Date | null) => (d ? day(addDays(d, TRASH_DAYS)) : "—");

// Confirmation avant une suppression définitive.
function ConfirmDelete({
  title,
  description,
  confirmLabel,
  disabled,
  onConfirm,
  trigger,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  disabled: boolean;
  onConfirm: () => void;
  trigger: ReactNode;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild disabled={disabled}>
        {trigger}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={onConfirm}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const linkClass = "font-medium text-primary hover:underline disabled:opacity-50";
const dangerClass =
  "font-medium text-muted-foreground hover:text-destructive hover:underline disabled:opacity-50";

function TrashPage() {
  const trash = Route.useLoaderData();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const empty = trash.campaigns.length === 0 && trash.candidates.length === 0;

  async function run(key: string, action: () => Promise<unknown>, success: string) {
    setBusy(key);
    try {
      await action();
      await router.invalidate();
      toast.success(success);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
            Corbeille
          </h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Les campagnes et les CV mis à la corbeille peuvent être restaurés pendant {TRASH_DAYS}{" "}
            jours. Ensuite, ils sont supprimés définitivement, avec leur historique.
          </p>
        </div>
        {!empty && (
          <ConfirmDelete
            title="Vider la corbeille ?"
            description="Tous les éléments de la corbeille seront supprimés définitivement. Cette action est irréversible."
            confirmLabel="Vider la corbeille"
            disabled={busy !== null}
            onConfirm={() => void run("vider", () => emptyTrash(), "La corbeille a été vidée.")}
            trigger={
              <button
                type="button"
                className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50"
              >
                Vider la corbeille
              </button>
            }
          />
        )}
      </div>

      {empty ? (
        <p className="mt-10 rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
          La corbeille est vide.
        </p>
      ) : (
        <div className="mt-10 space-y-10">
          {trash.campaigns.length > 0 && (
            <section aria-labelledby="trash-campaigns">
              <h2 id="trash-campaigns" className="font-display text-2xl font-semibold">
                Campagnes
              </h2>
              <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-card">
                {trash.campaigns.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {c.title}
                        {c.location && (
                          <span className="font-normal text-muted-foreground"> · {c.location}</span>
                        )}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {c.cvCount} CV · mise à la corbeille le {day(c.deletedAt)} · supprimée
                        définitivement le {purgeDay(c.deletedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                      <button
                        type="button"
                        disabled={busy !== null}
                        className={linkClass}
                        onClick={() =>
                          void run(
                            `c-${c.id}`,
                            () => restoreCampaign({ data: { id: c.id } }),
                            `Campagne « ${c.title} » restaurée.`,
                          )
                        }
                      >
                        Restaurer<span className="sr-only"> la campagne {c.title}</span>
                      </button>
                      <ConfirmDelete
                        title={`Supprimer définitivement « ${c.title} » ?`}
                        description={`La campagne, ses critères et ses ${c.cvCount} CV seront supprimés définitivement, avec leur historique. Cette action est irréversible.`}
                        confirmLabel="Supprimer définitivement"
                        disabled={busy !== null}
                        onConfirm={() =>
                          void run(
                            `c-${c.id}`,
                            () => deleteCampaign({ data: { id: c.id } }),
                            "Campagne supprimée définitivement.",
                          )
                        }
                        trigger={
                          <button type="button" className={dangerClass}>
                            Supprimer définitivement
                            <span className="sr-only"> la campagne {c.title}</span>
                          </button>
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {trash.candidates.length > 0 && (
            <section aria-labelledby="trash-candidates">
              <h2 id="trash-candidates" className="font-display text-2xl font-semibold">
                CV
              </h2>
              <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-card">
                {trash.candidates.map((c) => {
                  const code = candidateCode(c.seq);
                  return (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-4 p-4"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold">
                          {code}{" "}
                          <span className="font-sans font-normal text-muted-foreground">
                            · {c.campaignTitle}
                          </span>
                        </p>
                        <p className="truncate text-sm text-muted-foreground">
                          {c.fileName} · mis à la corbeille le {day(c.deletedAt)} · supprimé
                          définitivement le {purgeDay(c.deletedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 text-sm">
                        <button
                          type="button"
                          disabled={busy !== null}
                          className={linkClass}
                          onClick={() =>
                            void run(
                              `v-${c.id}`,
                              () => restoreCandidate({ data: c.id }),
                              `${code} restauré.`,
                            )
                          }
                        >
                          Restaurer<span className="sr-only"> le CV {code}</span>
                        </button>
                        <ConfirmDelete
                          title={`Supprimer définitivement le CV ${code} ?`}
                          description="Le CV et son historique seront supprimés définitivement. Cette action est irréversible."
                          confirmLabel="Supprimer définitivement"
                          disabled={busy !== null}
                          onConfirm={() =>
                            void run(
                              `v-${c.id}`,
                              () => deleteCandidate({ data: c.id }),
                              `${code} supprimé définitivement.`,
                            )
                          }
                          trigger={
                            <button type="button" className={dangerClass}>
                              Supprimer définitivement<span className="sr-only"> le CV {code}</span>
                            </button>
                          }
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
