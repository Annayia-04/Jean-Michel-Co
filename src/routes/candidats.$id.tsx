import { createFileRoute, Link, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { redirigerSiRhCoupe } from "@/lib/fonctions-coupees";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell, FlagChip, ScoreBadge, StageBadge, StatusBadge } from "@/components/AppShell";
import { NoteForm, StageControl, Timeline } from "@/components/CandidateFollowUp";
import { getCampaign } from "@/functions/campaigns";
import {
  getCandidate,
  listCandidateEvents,
  restoreCandidate,
  revealIdentity,
  trashCandidate,
} from "@/functions/candidates";
import {
  candidateCode,
  criteriaRate,
  sourceLabel,
  type CandidateIdentity,
} from "@/lib/candidate-types";
import { campaignAxes, scoreBreakdown } from "@/lib/scoring";

export const Route = createFileRoute("/candidats/$id")({
  // Espace RH masqué (lot L4, B9) : voir src/lib/fonctions-coupees.ts.
  beforeLoad: redirigerSiRhCoupe,
  loader: async ({ params }) => {
    const candidate = await getCandidate({ data: params.id });
    if (!candidate) throw notFound();
    const [campaign, events] = await Promise.all([
      getCampaign({ data: candidate.campaignId }),
      listCandidateEvents({ data: params.id }),
    ]);
    if (!campaign) throw notFound();
    return { candidate, campaign, events };
  },
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Fiche de synthèse anonymisée : points forts, zones d'attention et guide d'entretien structuré.",
      },
    ],
  }),
  component: CandidatePage,
});

function CandidatePage() {
  const { candidate: c, campaign, events } = Route.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();
  const [tab, setTab] = useState<"synthese" | "entretien" | "suivi">("synthese");
  const code = candidateCode(c.seq);
  const a = c.analysis;

  if (c.status !== "analyse" || !a) {
    return (
      <AppShell>
        <Link
          to="/campagnes/$id"
          params={{ id: campaign.id }}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← {campaign.title}
        </Link>
        <h1 className="mt-4 font-mono text-4xl font-semibold">{code}</h1>
        <div className="mt-4 flex items-center gap-4">
          <StatusBadge status={c.status} />
          {c.status !== "illisible" && (
            <Link
              to="/relecture/$id"
              params={{ id: c.id }}
              className="text-sm font-medium text-primary hover:underline"
            >
              Relire et analyser ce CV
            </Link>
          )}
        </div>
      </AppShell>
    );
  }

  const breakdown = scoreBreakdown(a.scores, campaignAxes(campaign));
  const total = breakdown.total;
  const criterionLabel = new Map(campaign.criteria.map((cr) => [cr.id, cr]));

  return (
    <AppShell>
      <Link
        to="/campagnes/$id"
        params={{ id: campaign.id }}
        className="text-sm text-muted-foreground hover:text-foreground print:hidden"
      >
        ← {campaign.title}
      </Link>

      <header className="mt-4 mb-8 flex flex-wrap items-end justify-between gap-6 border-b border-border pb-8">
        <div>
          <p className="text-sm uppercase tracking-[0.18em] text-primary">
            Profil anonymisé · {sourceLabel(c.source)} · reçu le{" "}
            {format(c.receivedAt, "d MMM yyyy", { locale: fr })}
          </p>
          <h1 className="font-mono text-4xl font-semibold tracking-tight">{code}</h1>
          <p className="mt-3 max-w-2xl font-display text-xl italic text-muted-foreground">
            « {a.summary} »
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ScoreBadge score={total} size="lg" />
          {c.stage && <StageBadge stage={c.stage} />}
          {c.eliminated && <FlagChip kind="attention" label="Critère éliminatoire non rempli" />}
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Sections de la fiche"
        className="mb-8 flex gap-1 border-b border-border print:hidden"
      >
        {(
          [
            ["synthese", "Fiche de synthèse"],
            ["entretien", "Préparer l'entretien"],
            ["suivi", "Suivi"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            id={`tab-${k}`}
            aria-selected={tab === k}
            aria-controls={`panel-${k}`}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === "synthese" ? (
        <section
          id="panel-synthese"
          role="tabpanel"
          aria-labelledby="tab-synthese"
          className="grid gap-8 md:grid-cols-3"
        >
          <div className="grid gap-6 sm:grid-cols-2 md:col-span-2">
            <Card title="Points forts" tone="success" items={a.strengths} />
            <Card title="Zones d'attention" tone="warning" items={a.concerns} />
            <div className="rounded-lg border border-border bg-card p-5 sm:col-span-2">
              <h2 className="font-display text-lg font-semibold">Drapeaux</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {a.flags.map((f) => (
                  <FlagChip key={f.label} {...f} />
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-5 sm:col-span-2">
              <h2 className="font-display text-lg font-semibold">Critères de pré-tri</h2>
              <ul className="mt-3 space-y-3 text-sm">
                {a.criteria.map((cr) => {
                  const def = criterionLabel.get(cr.criterionId);
                  return (
                    <li key={cr.criterionId} className="grid grid-cols-[auto_1fr] gap-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${cr.met === "oui" ? "bg-success/15 text-success" : cr.met === "non" ? "bg-destructive/10 text-destructive" : "bg-warning/20 text-warning-foreground"}`}
                      >
                        {cr.met === "oui"
                          ? "Rempli"
                          : cr.met === "non"
                            ? "Non rempli"
                            : "Incertain"}
                      </span>
                      <div>
                        <p className="font-medium">
                          {def
                            ? `${def.label} : ${def.value}`
                            : "Critère supprimé depuis l'analyse"}
                          {def?.eliminatory && (
                            <span className="text-muted-foreground"> · éliminatoire</span>
                          )}
                        </p>
                        <p className="text-muted-foreground">{cr.justification}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          <div className="space-y-6">
            <dl className="space-y-4 rounded-lg bg-secondary p-5 text-sm">
              <Fact
                k="Expérience"
                v={`${a.yearsExperience} an${a.yearsExperience >= 2 ? "s" : ""}`}
              />
              <Fact
                k="Plus longue inactivité"
                v={a.longestGapMonths ? `${a.longestGapMonths} mois` : "Aucune signalée"}
              />
              <Fact k="Diplôme" v={a.mainDegree} />
              {breakdown.rows.map((r) => (
                <Fact
                  key={r.axis.id}
                  k={`Points ${r.axis.label.toLowerCase()}`}
                  v={
                    r.score === null
                      ? "non noté (réanalyse nécessaire)"
                      : `${r.points}/${r.axis.weight}`
                  }
                />
              ))}
              <Fact k="Critères respectés" v={`${criteriaRate(a)} %`} />
            </dl>
            <IdentityPanel id={c.id} />
            <div className="space-y-2 text-sm print:hidden">
              <Link
                to="/relecture/$id"
                params={{ id: c.id }}
                className="block font-medium text-primary hover:underline"
              >
                Revoir l'anonymisation et relancer l'analyse
              </Link>
              <button
                type="button"
                className="font-medium text-muted-foreground hover:text-destructive hover:underline"
                onClick={async () => {
                  try {
                    await trashCandidate({ data: c.id });
                    toast.success(`${code} mis à la corbeille.`, {
                      action: {
                        label: "Annuler",
                        onClick: () =>
                          void restoreCandidate({ data: c.id }).then(() => router.invalidate()),
                      },
                    });
                    await navigate({ to: "/campagnes/$id", params: { id: campaign.id } });
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "L'opération a échoué.");
                  }
                }}
              >
                Mettre à la corbeille
              </button>
            </div>
          </div>
        </section>
      ) : tab === "suivi" ? (
        <section
          id="panel-suivi"
          role="tabpanel"
          aria-labelledby="tab-suivi"
          className="grid gap-10 lg:grid-cols-[1fr_320px]"
        >
          <div className="space-y-6">
            <StageControl candidateId={c.id} stage={c.stage} />
            <div>
              <h2 className="mb-2 font-display text-2xl font-semibold">Historique</h2>
              <Timeline events={events} />
            </div>
          </div>
          <aside className="space-y-3">
            <h2 className="font-display text-lg font-semibold">Ajouter une note</h2>
            <NoteForm candidateId={c.id} />
            <p className="text-xs text-muted-foreground">
              Visible par toute l'équipe. Supprimé avec le CV au bout de 24 mois.
            </p>
          </aside>
        </section>
      ) : (
        <section
          id="panel-entretien"
          role="tabpanel"
          aria-labelledby="tab-entretien"
          className="grid gap-10 lg:grid-cols-[1fr_280px]"
        >
          <div className="space-y-10">
            <div>
              <h2 className="font-display text-2xl font-semibold">Questions ouvertes</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Points de discussion — environ {a.questions.length > 6 ? "1 min 30" : "3 minutes"}{" "}
                chacun.
              </p>
              <ol className="mt-5 space-y-4">
                {a.questions.map((q, i) => (
                  <li
                    key={i}
                    className="grid grid-cols-[auto_1fr] gap-4 border-b border-border pb-4 break-inside-avoid"
                  >
                    <span className="font-display text-2xl text-primary tabular-nums">{i + 1}</span>
                    <div>
                      <p className="text-xs uppercase tracking-wider text-muted-foreground">
                        {q.theme}
                      </p>
                      <p className="mt-1 font-display text-lg">{q.question}</p>
                      <p className="mt-1 text-sm text-muted-foreground">Relance : {q.relance}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <h2 className="font-display text-2xl font-semibold">
                Mises en situation — travail en équipe
              </h2>
              <div className="mt-5 grid gap-4 md:grid-cols-3">
                {a.situations.map((s) => (
                  <article
                    key={s.title}
                    className="rounded-lg border border-border bg-card p-5 break-inside-avoid"
                  >
                    <h3 className="font-display text-lg font-semibold">{s.title}</h3>
                    <p className="mt-2 text-sm">{s.scenario}</p>
                    <p className="mt-3 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">À observer :</span> {s.observe}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </div>
          <aside className="h-fit rounded-lg bg-secondary p-5">
            <h2 className="font-display text-lg font-semibold">Déroulé conseillé</h2>
            <ol className="mt-4 space-y-3 text-sm">
              {/* 10 questions depuis le 07/10 ; les CV analysés avant gardent 5 questions. */}
              {(a.questions.length > 6
                ? ([
                    ["Accueil et présentation du poste", 3],
                    ["Questions ouvertes", 17],
                    ["Mises en situation", 7],
                    ["Questions du candidat", 3],
                  ] as const)
                : ([
                    ["Accueil et présentation du poste", 4],
                    ["Questions ouvertes", 14],
                    ["Mises en situation", 8],
                    ["Questions du candidat", 4],
                  ] as const)
              ).map(([l, m]) => (
                <li key={l} className="flex justify-between gap-3">
                  <span>{l}</span>
                  <span className="tabular-nums text-muted-foreground">{m} min</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 border-t border-border pt-3 font-display text-2xl font-semibold">
              30 min
            </p>
            <button
              type="button"
              onClick={() => window.print()}
              className="mt-4 w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 print:hidden"
            >
              Imprimer le guide
            </button>
          </aside>
        </section>
      )}
    </AppShell>
  );
}

// Levée de l'anonymat à la demande, pour recontacter la personne après la présélection.
function IdentityPanel({ id }: { id: string }) {
  const [identity, setIdentity] = useState<CandidateIdentity | null>(null);
  const [loading, setLoading] = useState(false);

  if (!identity) {
    return (
      <div className="rounded-lg border border-dashed border-border p-5 text-sm print:hidden">
        <h2 className="font-display text-lg font-semibold">Identité</h2>
        <p className="mt-1 text-muted-foreground">
          Masquée pour un tri sans biais. À afficher seulement pour recontacter la personne.
        </p>
        <button
          type="button"
          disabled={loading}
          onClick={async () => {
            setLoading(true);
            try {
              setIdentity((await revealIdentity({ data: id })).identity);
            } catch {
              toast.error("Impossible d'afficher l'identité.");
            } finally {
              setLoading(false);
            }
          }}
          className="mt-3 rounded-md border border-border px-3 py-1.5 font-medium hover:bg-secondary"
        >
          Afficher l'identité
        </button>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-border bg-card p-5 text-sm print:hidden">
      <h2 className="font-display text-lg font-semibold">Identité</h2>
      <dl className="mt-3 space-y-2">
        <Fact k="Nom" v={identity.name ?? "Non détecté"} />
        <Fact k="E-mail" v={identity.email ?? "Non détecté"} />
        <Fact k="Téléphone" v={identity.phone ?? "Non détecté"} />
      </dl>
      <a
        href={`/api/cv/${id}`}
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-block font-medium text-primary hover:underline"
      >
        Ouvrir le CV d'origine
      </a>
    </div>
  );
}

function Card({
  title,
  tone,
  items,
}: {
  title: string;
  tone: "success" | "warning";
  items: string[];
}) {
  return (
    <div
      className={`rounded-lg border-t-4 bg-card p-5 shadow-[var(--shadow-soft)] ${tone === "success" ? "border-success" : "border-warning"}`}
    >
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {items.map((i) => (
          <li key={i} className="flex gap-2">
            <span aria-hidden className="text-muted-foreground">
              —
            </span>
            {i}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}
