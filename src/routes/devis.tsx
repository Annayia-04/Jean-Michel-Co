import { createFileRoute, Link } from "@tanstack/react-router";
import { PageListe, TableauListe } from "@/components/jm/PageListe";
import { sasListStored } from "@/functions/sas";
import { DOC_TYPES } from "@/lib/sas";

// Devis et appels d'offres, sur le gabarit « page de liste » (ECRANS_NON_DESSINES.md § 3).
// Ce sont les documents déjà rangés dont le type est devis ou appel d'offres : la page ne fabrique
// aucune donnée, elle montre ce que la base contient et renvoie vers la demande à l'assistant.
export const Route = createFileRoute("/devis")({
  loader: () => sasListStored(),
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Devis et appels d'offres : analyse avec l'IA sans révéler clients ni fournisseurs.",
      },
    ],
  }),
  component: DevisPage,
});

const TYPES_DEVIS = new Set(["devis", "appel_offres"]);

function dateCourte(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function DevisPage() {
  const documents = Route.useLoaderData();
  const devis = documents.filter((d) => TYPES_DEVIS.has(d.docType));

  return (
    <PageListe
      titre="Devis et appels d'offres"
      sous="Clients, fournisseurs, contacts et numéros sont remplacés par des étiquettes avant tout envoi à l'IA, y compris sous accord de confidentialité."
      action={
        <Link to="/anonymiser" className="jm-btn">
          Déposer un devis
        </Link>
      }
    >
      <TableauListe
        colonnes={["Document", "Type", "Réponses", "Rangé par", "Date"]}
        vide={
          <>
            <p className="jm-liste__vide-titre">Aucun devis pour le moment</p>
            <p className="jm-liste__vide-texte">
              Déposez un devis ou un appel d'offres : il sera étiqueté ici, prêt à être analysé.
            </p>
            <Link to="/anonymiser" className="jm-btn">
              Déposer un document
            </Link>
          </>
        }
      >
        {devis.map((d) => (
          <tr key={d.id}>
            <td>
              <Link to="/sas" search={{ stocke: d.id }} className="jm-tableau__nom">
                {d.fileName}
              </Link>
            </td>
            <td className="jm-tableau__meta">{DOC_TYPES[d.docType] ?? "Document"}</td>
            <td className="jm-tableau__meta">{d.answers}</td>
            <td className="jm-tableau__meta">{d.author ?? "—"}</td>
            <td className="jm-tableau__meta">{dateCourte(d.createdAt)}</td>
          </tr>
        ))}
      </TableauListe>
    </PageListe>
  );
}
