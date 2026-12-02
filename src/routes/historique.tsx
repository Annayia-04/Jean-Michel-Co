import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useState } from "react";
import { PageListe, TableauListe } from "@/components/jm/PageListe";
import { listCampaigns } from "@/functions/campaigns";
import { HISTORY_PAGE_SIZE, listEvents } from "@/functions/history";
import { describeEvent, eventGroups, eventText, type EventType } from "@/lib/pipeline";

// Journal des actions, sur le gabarit « page de liste » (ECRANS_NON_DESSINES.md § 3).
// Les filtres sont les pastilles de la maquette ; le tableau reprend les colonnes annoncées :
// Document, Action, Par, Quand. L'export reste celui qui existait.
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
    <PageListe
      titre="Historique"
      sous={`Qui a fait quoi, et quand : CV reçus et analysés, étapes du recrutement, notes, identités consultées, campagnes et comptes. Conservé ${retentionMonths} mois.`}
      action={
        <a href="/api/export/historique" className="jm-btn">
          Exporter (Excel)
        </a>
      }
    >
      <div className="jm-filtres" role="group" aria-label="Type d'action">
        {Object.entries(groupLabels).map(([cle, libelle]) => (
          <button
            key={cle}
            type="button"
            aria-pressed={group === cle}
            onClick={() => setGroup(cle as Group)}
            className="jm-filtre"
            data-actif={group === cle}
          >
            {libelle}
          </button>
        ))}
        <label htmlFor="history-campaign" className="jm-sr">
          Campagne
        </label>
        <select
          id="history-campaign"
          value={campaignId}
          onChange={(e) => setCampaignId(e.target.value)}
          className="jm-filtre__select"
        >
          <option value="">Toutes les campagnes</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </div>

      <TableauListe
        colonnes={["Quand", "Action", "Par", "Campagne"]}
        vide={
          <>
            <p className="jm-liste__vide-titre">Aucune action à afficher</p>
            <p className="jm-liste__vide-texte">
              Changez de filtre, ou commencez par déposer un document : chaque geste s'inscrit ici.
            </p>
          </>
        }
      >
        {visible.map((e) => {
          const texte = eventText(e.details);
          const code = typeof e.details["code"] === "string" ? e.details["code"] : null;
          const campagne =
            e.campaignTitle ??
            (typeof e.details["campaignTitle"] === "string"
              ? e.details["campaignTitle"]
              : null);
          return (
            <tr key={e.id}>
              <td className="jm-tableau__meta">
                <time dateTime={new Date(e.createdAt).toISOString()}>
                  {format(e.createdAt, "d MMM yyyy, HH:mm", { locale: fr })}
                </time>
              </td>
              <td>
                {code && e.candidateId ? (
                  <Link
                    to="/candidats/$id"
                    params={{ id: e.candidateId }}
                    className="jm-journal__code"
                  >
                    {code}
                  </Link>
                ) : code ? (
                  <span className="jm-journal__code">{code}</span>
                ) : null}
                <span className="jm-journal__action">{describeEvent(e.type, e.details)}</span>
                {texte && <p className="jm-journal__texte">{texte}</p>}
              </td>
              <td className="jm-tableau__meta">{e.actorName ?? "Compte supprimé"}</td>
              <td className="jm-tableau__meta">
                {campagne && e.type !== "campagne_creee" && e.type !== "campagne_supprimee"
                  ? campagne
                  : "—"}
              </td>
            </tr>
          );
        })}
      </TableauListe>

      {events.length >= HISTORY_PAGE_SIZE && (
        <p className="jm-fiche__aide">
          Seules les {HISTORY_PAGE_SIZE} dernières actions sont affichées. L'export contient tout
          l'historique.
        </p>
      )}
    </PageListe>
  );
}
