import { createFileRoute, Link, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { redirigerSiRhCoupe } from "@/lib/fonctions-coupees";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell, FlagChip, ScoreBadge, StageBadge } from "@/components/AppShell";
import { candidateStages, stageLabels, type CandidateStage } from "@/lib/pipeline";
import { CampaignFormDialog, CriterionDialog } from "@/components/CampaignDialogs";
import { ReanalyzeDialog } from "@/components/CampaignReanalysis";
import { VoiceInstructionDialog } from "@/components/VoiceInstructionDialog";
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
import { listCampaignCandidates } from "@/functions/candidates";
import { getGmailStatus } from "@/functions/gmail";
import { AxesEditor } from "@/components/AxesEditor";
import { TRASH_DAYS, candidateCode, type CandidateAnalysis } from "@/lib/candidate-types";
import { campaignAxes, scoreBreakdown, type AxisRow } from "@/lib/scoring";
import { profilesLabel, shortlistSizes } from "@/lib/campaign-schema";
import {
  deleteCriterion,
  getCampaign,
  restoreCampaign,
  saveCriterion,
  setShortlistSize,
  toggleCriterion,
  trashCampaign,
  updateCampaign,
  updateScoreAxes,
} from "@/functions/campaigns";

export const Route = createFileRoute("/campagnes/$id")({
  // Espace RH masqué (lot L4, B9) : voir src/lib/fonctions-coupees.ts.
  beforeLoad: redirigerSiRhCoupe,
  loader: async ({ params }) => {
    const [campaign, candidates, gmail] = await Promise.all([
      getCampaign({ data: params.id }),
      listCampaignCandidates({ data: params.id }),
      getGmailStatus(),
    ]);
    if (!campaign) throw notFound();
    return { campaign, candidates, gmailLabels: gmail.labels };
  },
  head: () => ({
    meta: [
      {
        name: "description",
        content: "Critères de pré-tri, scoring et meilleurs profils anonymisés de la campagne.",
      },
      {
        property: "og:description",
        content: "Classement des CV anonymisés par points et drapeaux.",
      },
    ],
  }),
  component: CampaignPage,
});

// `refresh` recharge les données de la page après un enregistrement (les erreurs remontent à l'appelant,
// ce qui laisse les fenêtres de saisie ouvertes) ; `save` fait de même en affichant l'erreur lui-même.
function useSave() {
  const router = useRouter();
  const refresh = async (success?: string) => {
    await router.invalidate();
    if (success) toast.success(success);
  };
  const save = async (action: () => Promise<unknown>, success?: string) => {
    try {
      await action();
      await refresh(success);
    } catch (error) {
      console.error(error);
      toast.error("L'enregistrement a échoué. Réessayez dans un instant.");
    }
  };
  return { save, refresh };
}

function CampaignPage() {
  const { campaign, candidates, gmailLabels } = Route.useLoaderData();
  const navigate = useNavigate();
  const { save, refresh } = useSave();
  const axes = campaignAxes(campaign);
  // Score recalculé avec les axes et la pondération actuels ; les CV éliminés passent après les autres.
  const list = candidates
    .filter(
      (c): c is typeof c & { analysis: CandidateAnalysis } =>
        c.status === "analyse" && !!c.analysis,
    )
    .map((c) => {
      const breakdown = scoreBreakdown(c.analysis.scores, axes);
      return {
        ...c,
        code: candidateCode(c.seq),
        rows: breakdown.rows,
        total: breakdown.total,
        missing: breakdown.missing,
      };
    })
    .sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.total - a.total);
  // Axes ajoutés après l'analyse de certains CV : ils ne seront notés qu'après une réanalyse.
  const unscored = list.filter((c) => c.missing.length > 0);
  const missingAxes = [...new Set(unscored.flatMap((c) => c.missing.map((a) => a.label)))];
  const pending = candidates.length - list.length;
  const size = campaign.shortlistSize;
  // Les CV refusés quittent le top pour laisser la place aux suivants.
  const top = list.filter((c) => !c.eliminated && c.stage !== "refuse").slice(0, size);
  const rest = list.filter((c) => !top.includes(c));
  const [stageFilter, setStageFilter] = useState<CandidateStage | null>(null);
  const filtered = stageFilter ? list.filter((c) => c.stage === stageFilter) : [];
  const filterOptions: { value: CandidateStage | null; label: string; count: number }[] = [
    { value: null, label: "Tous", count: list.length },
    ...candidateStages.map((s) => ({
      value: s,
      label: stageLabels[s],
      count: list.filter((c) => c.stage === s).length,
    })),
  ];

  function renderCard(c: (typeof list)[number], rank: number) {
    return (
      <li key={c.id}>
        <Link
          to="/candidats/$id"
          params={{ id: c.id }}
          className="group grid grid-cols-[auto_1fr_auto] items-start gap-5 rounded-lg border border-border bg-card p-5 transition-shadow hover:shadow-[var(--shadow-soft)]"
        >
          <span className="font-display text-3xl font-semibold text-muted-foreground/60 tabular-nums">
            {String(rank).padStart(2, "0")}
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold group-hover:text-primary">
                {c.code}
              </span>
              {c.stage && <StageBadge stage={c.stage} />}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{c.analysis.summary}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {c.eliminated && (
                <FlagChip kind="attention" label="Critère éliminatoire non rempli" />
              )}
              {c.analysis.flags.map((f) => (
                <FlagChip key={f.label} {...f} />
              ))}
            </div>
            <Breakdown rows={c.rows} />
          </div>
          <ScoreBadge score={c.total} />
        </Link>
      </li>
    );
  }

  return (
    <AppShell>
      <Link to="/rh" className="text-sm text-muted-foreground hover:text-foreground">
        ← Toutes les campagnes
      </Link>
      <header className="mt-4 mb-10 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-sm uppercase tracking-[0.18em] text-primary">
            {[campaign.team, campaign.location, campaign.status].filter(Boolean).join(" · ")}
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
            {campaign.title}
          </h1>
          <CampaignFormDialog
            title="Modifier la campagne"
            submitLabel="Enregistrer"
            showStatus
            gmailLabels={gmailLabels}
            defaultValues={{
              title: campaign.title,
              team: campaign.team,
              location: campaign.location,
              gmailLabel: campaign.gmailLabel,
              status: campaign.status,
              shortlistSize: campaign.shortlistSize,
            }}
            onSubmit={async (values) => {
              await updateCampaign({ data: { id: campaign.id, ...values } });
              await refresh("Campagne enregistrée.");
            }}
            extraActions={
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button
                    type="button"
                    className="text-sm font-medium text-destructive hover:underline"
                  >
                    Mettre la campagne à la corbeille
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      Mettre « {campaign.title} » à la corbeille ?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      La campagne, ses critères et ses {candidates.length} CV seront placés dans la
                      corbeille. Vous pourrez les restaurer pendant {TRASH_DAYS} jours ; ensuite,
                      ils seront supprimés définitivement.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      onClick={async () => {
                        try {
                          await trashCampaign({ data: { id: campaign.id } });
                          toast.success(`Campagne « ${campaign.title} » mise à la corbeille.`, {
                            action: {
                              label: "Annuler",
                              onClick: () =>
                                void restoreCampaign({ data: { id: campaign.id } }).then(() =>
                                  navigate({ to: "/campagnes/$id", params: { id: campaign.id } }),
                                ),
                            },
                          });
                          await navigate({ to: "/rh" });
                        } catch (error) {
                          console.error(error);
                          toast.error("La mise à la corbeille a échoué.");
                        }
                      }}
                    >
                      Mettre à la corbeille
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            }
            trigger={
              <button
                type="button"
                className="mt-2 text-sm font-medium text-primary hover:underline"
              >
                Modifier la campagne
              </button>
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="shortlist-size" className="text-sm text-muted-foreground">
              Faire ressortir
            </label>
            <select
              id="shortlist-size"
              value={size}
              onChange={(e) =>
                save(() =>
                  setShortlistSize({ data: { id: campaign.id, size: Number(e.target.value) } }),
                )
              }
              className="h-9 rounded-md border border-input bg-card px-3 text-sm font-medium shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {shortlistSizes.map((n) => (
                <option key={n} value={n}>
                  {profilesLabel(n)}
                </option>
              ))}
            </select>
          </div>
          <ReanalyzeDialog
            targets={list.map((c) => ({ id: c.id, code: c.code }))}
            onFinished={(updated) => refresh(updated > 0 ? "Classement mis à jour." : undefined)}
          />
        </div>
      </header>

      <div className="grid gap-10 lg:grid-cols-[1fr_320px]">
        <section aria-labelledby="top-title">
          {list.length > 0 && (
            <div className="mb-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-medium text-muted-foreground">Suivi du recrutement</h2>
                <a
                  href={`/api/export/campagne/${campaign.id}`}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  Exporter (Excel)
                </a>
              </div>
              <div
                className="mt-2 flex flex-wrap gap-2"
                role="group"
                aria-label="Filtrer par étape"
              >
                {filterOptions.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={stageFilter === option.value}
                    onClick={() => setStageFilter(option.value)}
                    className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                      stageFilter === option.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border hover:bg-secondary"
                    }`}
                  >
                    {option.label} <span className="tabular-nums opacity-70">{option.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <h2 id="top-title" className="mb-4 font-display text-2xl font-semibold">
            {stageFilter
              ? `Étape « ${stageLabels[stageFilter]} »`
              : size === 1
                ? "Le meilleur profil"
                : `Les ${size} meilleurs profils`}
          </h2>
          {unscored.length > 0 && (
            <p
              role="status"
              className="mb-4 rounded-md bg-warning/20 p-3 text-sm text-warning-foreground"
            >
              {unscored.length > 1 ? `${unscored.length} CV n'ont` : "1 CV n'a"} pas encore de note
              pour {missingAxes.map((l) => `« ${l} »`).join(", ")} : utilisez « Réanalyser les CV »
              en haut de la page pour qu'ils soient classés sur tous les axes.
            </p>
          )}
          {pending > 0 && (
            <p className="mb-4 rounded-md bg-accent p-3 text-sm text-accent-foreground">
              {pending} CV en attente de relecture ou d'analyse.{" "}
              <Link to="/import" className="font-medium underline">
                Les traiter
              </Link>
            </p>
          )}
          {list.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
              Aucun CV analysé pour cette campagne.{" "}
              <Link to="/import" className="text-primary hover:underline">
                Déposer des CV
              </Link>
            </p>
          ) : stageFilter ? (
            filtered.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
                Aucun CV à cette étape.
              </p>
            ) : (
              <ol className="space-y-3">{filtered.map((c, i) => renderCard(c, i + 1))}</ol>
            )
          ) : (
            <ol className="space-y-3">{top.map((c, i) => renderCard(c, i + 1))}</ol>
          )}
          {!stageFilter && rest.length > 0 && (
            <details className="mt-8">
              <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                {rest.length > 1 ? `Voir les ${rest.length} autres CV` : "Voir l'autre CV"}
              </summary>
              <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
                {rest.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-4 p-4">
                    <Link
                      to="/candidats/$id"
                      params={{ id: c.id }}
                      className="font-mono text-sm hover:text-primary"
                    >
                      {c.code}
                    </Link>
                    <div className="flex flex-1 flex-wrap gap-2">
                      {c.stage && <StageBadge stage={c.stage} />}
                      {c.eliminated && (
                        <FlagChip kind="attention" label="Critère éliminatoire non rempli" />
                      )}
                      {c.analysis.flags.map((f) => (
                        <FlagChip key={f.label} {...f} />
                      ))}
                    </div>
                    <ScoreBadge score={c.total} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <aside aria-labelledby="crit-title" className="space-y-8">
          <div className="rounded-lg border border-border bg-card p-5">
            <h2 id="crit-title" className="font-display text-xl font-semibold">
              Critères de pré-tri
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Modifiables pour cette campagne.</p>
            <VoiceInstructionDialog campaignId={campaign.id} onRefresh={refresh} />
            {campaign.criteria.length === 0 && (
              <p className="mt-4 text-sm text-muted-foreground">Aucun critère pour l'instant.</p>
            )}
            <ul className="mt-4 space-y-4">
              {campaign.criteria.map((cr) => (
                <li key={cr.id} className="flex items-start gap-3">
                  <input
                    id={`crit-${cr.id}`}
                    type="checkbox"
                    checked={cr.enabled}
                    onChange={() =>
                      save(() => toggleCriterion({ data: { id: cr.id, enabled: !cr.enabled } }))
                    }
                    className="mt-1 h-4 w-4 accent-[var(--primary)]"
                  />
                  <div className="min-w-0 flex-1 text-sm">
                    <label htmlFor={`crit-${cr.id}`} className="block font-medium">
                      {cr.label}
                    </label>
                    <span className="text-muted-foreground">
                      {cr.value || "—"}
                      {cr.eliminatory && " · éliminatoire"}
                    </span>
                    <div className="mt-1 flex gap-3 text-xs">
                      <CriterionDialog
                        title="Modifier le critère"
                        defaultValues={{
                          kind: cr.kind,
                          label: cr.label,
                          value: cr.value,
                          eliminatory: cr.eliminatory,
                        }}
                        onSubmit={async (values) => {
                          await saveCriterion({
                            data: { ...values, id: cr.id, campaignId: campaign.id },
                          });
                          await refresh("Critère enregistré.");
                        }}
                        trigger={
                          <button
                            type="button"
                            className="font-medium text-primary hover:underline"
                          >
                            Modifier<span className="sr-only"> {cr.label}</span>
                          </button>
                        }
                      />
                      <button
                        type="button"
                        className="font-medium text-muted-foreground hover:text-destructive hover:underline"
                        onClick={() =>
                          save(() => deleteCriterion({ data: { id: cr.id } }), "Critère supprimé.")
                        }
                      >
                        Supprimer<span className="sr-only"> {cr.label}</span>
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <CriterionDialog
              title="Ajouter un critère"
              onSubmit={async (values) => {
                await saveCriterion({ data: { ...values, campaignId: campaign.id } });
                await refresh("Critère ajouté.");
              }}
              trigger={
                <button
                  type="button"
                  className="mt-4 text-sm font-medium text-primary hover:underline"
                >
                  + Ajouter un critère
                </button>
              }
            />
          </div>
          <AxesEditor
            key={JSON.stringify(axes)}
            initial={axes}
            description="Ajoutez, retirez ou réglez les axes notés par l'IA (total de 100 %)."
            onSave={async (next) => {
              await updateScoreAxes({ data: { id: campaign.id, axes: next } });
              await refresh("Pondération enregistrée.");
            }}
          />
          <p className="text-sm text-muted-foreground">
            Source Gmail :{" "}
            <span className="font-mono text-xs">{campaign.gmailLabel || "non renseignée"}</span>
          </p>
        </aside>
      </div>
    </AppShell>
  );
}

// Points de chaque axe (un axe ajouté après l'analyse n'est pas encore noté).
function Breakdown({ rows }: { rows: AxisRow[] }) {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
      {rows.map((r) => (
        <div key={r.axis.id}>
          <dt className="truncate text-muted-foreground">{r.axis.label}</dt>
          <dd className="font-medium tabular-nums">
            {r.score === null ? (
              <span className="text-muted-foreground">non noté</span>
            ) : (
              `${r.points}/${r.axis.weight}`
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
