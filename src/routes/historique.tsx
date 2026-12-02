import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { listCampaigns } from "@/functions/campaigns";
import { HISTORY_PAGE_SIZE, listEvents } from "@/functions/history";
import { describeEvent, eventGroups, eventText, type EventType } from "@/lib/pipeline";

export const Route = createFileRoute("/historique")({
  loader: async () => {
    const [events, campaigns] = await Promise.all([listEvents({ data: {} }), listCampaigns()]);
    return { events, campaigns };
  },
  head: () => ({
    meta: [{ name: "description", content: "Journal des actions de l'équipe de recrutement." }],
  }),
  component: HistoryPage,
});

type Group = "tout" | keyof typeof eventGroups;

const groupLabels: Record<Group, string> = {
  tout: "Tout",
  candidats: "Candidats",
  campagnes: "Campagnes",
  comptes: "Comptes",
  parametres: "Paramètres et imports",
  assistant: "Assistant",
};

function HistoryPage() {
  const { events, campaigns } = Route.useLoaderData();
  const { retentionMonths } = Route.useRouteContext();
  const [group, setGroup] = useState<Group>("tout");
  const [campaignId, setCampaignId] = useState("");

  const groupTypes: readonly EventType[] | null = group === "tout" ? null : eventGroups[group];
  const visible = events.filter(
    (e) =>
      (!groupTypes || groupTypes.includes(e.type)) && (!campaignId || e.campaignId === campaignId),
  );

  return (
    <AppShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
            Historique
          </h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Qui a fait quoi, et quand : CV reçus et analysés, étapes du recrutement, notes,
            identités consultées, campagnes et comptes. Conservé {retentionMonths} mois.
          </p>
        </div>
        <a
          href="/api/export/historique"
          className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-secondary"
        >
          Exporter (Excel)
        </a>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Type d'action">
          {(Object.keys(groupLabels) as Group[]).map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={group === g}
              onClick={() => setGroup(g)}
              className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                group === g
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:bg-secondary"
              }`}
            >
              {groupLabels[g]}
            </button>
          ))}
        </div>
        <label htmlFor="history-campaign" className="sr-only">
          Campagne
        </label>
        <select
          id="history-campaign"
          value={campaignId}
          onChange={(e) => setCampaignId(e.target.value)}
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <option value="">Toutes les campagnes</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </div>

      {visible.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
          Aucune action à afficher.
        </p>
      ) : (
        <ol className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
          {visible.map((e) => {
            const text = eventText(e.details);
            const code = typeof e.details["code"] === "string" ? e.details["code"] : null;
            const campaignLabel =
              e.campaignTitle ??
              (typeof e.details["campaignTitle"] === "string" ? e.details["campaignTitle"] : null);
            return (
              <li key={e.id} className="grid gap-x-6 gap-y-1 p-4 text-sm sm:grid-cols-[9rem_1fr]">
                <time
                  dateTime={new Date(e.createdAt).toISOString()}
                  className="text-muted-foreground tabular-nums"
                >
                  {format(e.createdAt, "d MMM yyyy, HH:mm", { locale: fr })}
                </time>
                <div className="min-w-0">
                  <p>
                    {code && e.candidateId ? (
                      <Link
                        to="/candidats/$id"
                        params={{ id: e.candidateId }}
                        className="mr-2 font-mono text-xs font-semibold text-primary hover:underline"
                      >
                        {code}
                      </Link>
                    ) : code ? (
                      <span className="mr-2 font-mono text-xs font-semibold">{code}</span>
                    ) : null}
                    <span>{describeEvent(e.type, e.details)}</span>
                  </p>
                  <p className="text-muted-foreground">
                    {e.actorName ?? "Compte supprimé"}
                    {campaignLabel && e.type !== "campagne_creee" && e.type !== "campagne_supprimee"
                      ? ` · ${campaignLabel}`
                      : ""}
                  </p>
                  {text && (
                    <p className="mt-1 line-clamp-3 whitespace-pre-line rounded-md bg-secondary px-3 py-2 break-words">
                      {text}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {events.length >= HISTORY_PAGE_SIZE && (
        <p className="mt-4 text-sm text-muted-foreground">
          Seules les {HISTORY_PAGE_SIZE} dernières actions sont affichées. L'export contient tout
          l'historique.
        </p>
      )}
    </AppShell>
  );
}
