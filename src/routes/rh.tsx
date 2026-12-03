import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { redirigerSiRhCoupe } from "@/lib/fonctions-coupees";
import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import { AppShell } from "@/components/AppShell";
import { CampaignFormDialog } from "@/components/CampaignDialogs";
import { createCampaign, listCampaigns } from "@/functions/campaigns";
import { getGmailStatus } from "@/functions/gmail";
import { getDashboard } from "@/functions/history";
import { getSetupChecklist } from "@/functions/settings";
import { describeEvent } from "@/lib/pipeline";

export const Route = createFileRoute("/rh")({
  // Espace RH masqué (lot L4, B9) : voir src/lib/fonctions-coupees.ts.
  beforeLoad: redirigerSiRhCoupe,
  loader: async ({ context }) => {
    const [campaigns, dashboard, setup, gmail] = await Promise.all([
      listCampaigns(),
      getDashboard(),
      context.user?.role === "admin" ? getSetupChecklist() : Promise.resolve(null),
      getGmailStatus(),
    ]);
    return { campaigns, dashboard, setup, gmailLabels: gmail.labels };
  },
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Suivez vos campagnes de recrutement : CV anonymisés, scoring par critères et meilleurs profils.",
      },
      {
        property: "og:description",
        content: "Pré-tri anonymisé des CV et préparation d'entretiens structurés pour PME.",
      },
    ],
  }),
  component: Dashboard,
});

function plural(n: number, one: string, many: string) {
  return `${n} ${n > 1 ? many : one}`;
}

function Dashboard() {
  const { campaigns, dashboard, setup, gmailLabels } = Route.useLoaderData();
  const navigate = useNavigate();
  const setupDone = setup ? setup.filter((s) => s.done).length : 0;
  const s = (n: number) => (n > 1 ? "s" : "");
  const todo = [
    { n: dashboard.toReview, label: "CV à relire avant analyse", to: "/anonymiser" as const },
    {
      n: dashboard.problems,
      label: `CV en erreur ou illisible${s(dashboard.problems)}`,
      to: "/anonymiser" as const,
    },
    {
      n: dashboard.toProcess,
      label: `candidat${s(dashboard.toProcess)} analysé${s(dashboard.toProcess)} à traiter`,
      to: null,
    },
    {
      n: dashboard.interviews,
      label: `candidat${s(dashboard.interviews)} à l'étape Entretien`,
      to: null,
    },
  ].filter((t) => t.n > 0);

  const rows = campaigns;
  const active = rows.filter((c) => c.status !== "Clôturée");
  const totalCv = rows.reduce((sum, c) => sum + c.cvCount, 0);
  const toMeet = active.reduce((sum, c) => sum + Math.min(c.shortlistSize, c.analyzedCount), 0);
  const today = format(new Date(), "EEEE d MMMM", { locale: fr });

  return (
    <AppShell>
      <nav aria-label="Module RH" className="mb-8 flex flex-wrap gap-2 text-sm">
        {[
          { to: "/import", label: "Réception des CV" },
          { to: "/historique", label: "Historique" },
          { to: "/corbeille", label: "Corbeille" },
        ].map((l) => (
          <Link
            key={l.to}
            to={l.to}
            className="rounded-full border border-border px-3 py-1 hover:bg-secondary"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      <section className="mb-12 grid gap-8 md:grid-cols-[1.4fr_1fr] md:items-end">
        <div>
          <p className="mb-3 text-sm font-medium uppercase tracking-[0.18em] text-primary">
            RH · {today}
          </p>
          <h1 className="font-display text-4xl leading-tight font-semibold tracking-tight md:text-5xl">
            {plural(active.length, "campagne en cours", "campagnes en cours")},{" "}
            <em className="text-primary">{plural(totalCv, "CV", "CV")}</em>{" "}
            {totalCv > 1 ? "anonymisés" : "anonymisé"}.
          </h1>
        </div>
        <dl className="grid grid-cols-3 gap-4 border-l border-border pl-6">
          {[
            [String(totalCv), "CV reçus"],
            [String(toMeet), "à rencontrer"],
            ["30 min", "durée visée d'entretien"],
          ].map(([v, l]) => (
            <div key={l}>
              <dt className="text-xs text-muted-foreground">{l}</dt>
              <dd className="font-display text-2xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      {setup && setupDone < setup.length && (
        <p className="mb-8 rounded-md bg-accent p-4 text-sm text-accent-foreground">
          Mise en service : {setupDone} / {setup.length} étapes terminées.{" "}
          <Link to="/parametres" className="font-medium underline">
            Compléter les paramètres
          </Link>
        </p>
      )}

      <section className="mb-12 grid gap-8 md:grid-cols-2">
        <div>
          <h2 className="font-display text-2xl font-semibold">À faire</h2>
          {todo.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Rien en attente pour l'instant.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
              {todo.map((t) => (
                <li key={t.label} className="flex items-center gap-4 p-4">
                  <span className="font-display text-3xl font-semibold tabular-nums text-primary">
                    {t.n}
                  </span>
                  {t.to ? (
                    <Link to={t.to} className="text-sm font-medium hover:underline">
                      {t.label}
                    </Link>
                  ) : (
                    <span className="text-sm font-medium">{t.label}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-display text-2xl font-semibold">Activité récente</h2>
            <Link to="/historique" className="text-sm font-medium text-primary hover:underline">
              Tout l'historique
            </Link>
          </div>
          {dashboard.recent.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Aucune action pour l'instant.</p>
          ) : (
            <ol className="mt-3 space-y-3 text-sm">
              {dashboard.recent.map((e) => {
                const code = typeof e.details["code"] === "string" ? e.details["code"] : null;
                return (
                  <li key={e.id} className="grid grid-cols-[5.5rem_1fr] gap-3">
                    <time className="text-muted-foreground tabular-nums">
                      {format(e.createdAt, "d MMM HH:mm", { locale: fr })}
                    </time>
                    <p className="min-w-0">
                      {code && e.candidateId ? (
                        <Link
                          to="/candidats/$id"
                          params={{ id: e.candidateId }}
                          className="mr-1 font-mono text-xs font-semibold text-primary hover:underline"
                        >
                          {code}
                        </Link>
                      ) : null}
                      {describeEvent(e.type, e.details)}
                      <span className="text-muted-foreground">
                        {" "}
                        · {e.actorName ?? "Automatique"}
                      </span>
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </section>

      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-2xl font-semibold">Campagnes</h2>
        <CampaignFormDialog
          title="Nouvelle campagne"
          gmailLabels={gmailLabels}
          description="Les critères par défaut (diplôme, expérience appréciée, outils…) sont ajoutés automatiquement. Vous pourrez les adapter à cette campagne."
          submitLabel="Créer la campagne"
          defaultValues={{
            title: "",
            team: "",
            location: "",
            gmailLabel: "",
            status: "Ouverte",
            shortlistSize: 7,
          }}
          onSubmit={async (values) => {
            const { id } = await createCampaign({ data: values });
            await navigate({ to: "/campagnes/$id", params: { id } });
          }}
          trigger={
            <button
              type="button"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Nouvelle campagne
            </button>
          }
        />
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
          Aucune campagne pour l'instant. Créez-en une pour commencer.
        </p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {rows.map((c) => (
            <li key={c.id}>
              <Link
                to="/campagnes/$id"
                params={{ id: c.id }}
                className="group grid gap-2 py-6 transition-colors hover:bg-secondary/60 md:grid-cols-[2fr_1fr_1fr_auto] md:items-center md:px-3"
              >
                <div>
                  <p className="font-display text-xl font-semibold group-hover:text-primary">
                    {c.title}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {[c.team, c.location].filter(Boolean).join(" · ")}
                    {(c.team || c.location) && " · "}ouverte le{" "}
                    {format(parseISO(c.openedAt), "d MMM yyyy", { locale: fr })}
                  </p>
                </div>
                <p className="text-sm">
                  <span className="font-medium">{c.cvCount}</span> CV · top {c.shortlistSize}
                  {c.pendingCount > 0 && (
                    <span className="block text-xs text-primary">{c.pendingCount} à traiter</span>
                  )}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  Libellé : <span className="font-mono text-xs">{c.gmailLabel || "—"}</span>
                </p>
                <span
                  className={`w-fit rounded-full px-3 py-1 text-xs font-medium ${c.status === "Ouverte" ? "bg-success/15 text-success" : c.status === "Entretiens" ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground"}`}
                >
                  {c.status}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AppShell>
  );
}
