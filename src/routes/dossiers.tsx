import { createFileRoute, Link } from "@tanstack/react-router";
import { Coque } from "@/components/jm/Coque";
import { PanneauDocuments } from "@/components/jm/PanneauDocuments";
import { sasListStored } from "@/functions/sas";
import { DOC_TYPES, FOLDER_LABELS, type DocType } from "@/lib/sas";

// Écran 12 de la maquette : les neuf dossiers, un compteur chacun. Lecture seule — c'est le type
// détecté qui range, l'utilisatrice ne classe pas (WIREFRAMES_V2 § 6).
export const Route = createFileRoute("/dossiers")({
  loader: () => sasListStored(),
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Les neuf dossiers de rangement automatique : un document va dans le dossier de son type.",
      },
    ],
  }),
  component: Dossiers,
});

const DOSSIERS = Object.keys(DOC_TYPES) as DocType[];

function Dossiers() {
  const documents = Route.useLoaderData();
  const compte = (type: DocType) => documents.filter((d) => d.docType === type).length;

  return (
    <Coque commandes={<PanneauDocuments documents={documents} />} pastille={documents.length}>
      <p className="jm-bord__head">
        Dossiers <span>· le type détecté décide, vous ne rangez pas</span>
      </p>
      <p>
        <Link to="/corbeille" className="jm-btn jm-btn--clair">
          Corbeille
        </Link>
      </p>

      <ul className="jm-dossiers">
        {DOSSIERS.map((type) => {
          const total = compte(type);
          return (
            <li key={type}>
              <Link
                to="/documents"
                className="jm-dossier"
                aria-label={`${FOLDER_LABELS[type]} : ${total} document${total > 1 ? "s" : ""}`}
              >
                <span className="jm-dossier__puce" data-dossier={type} aria-hidden="true" />
                <span className="jm-dossier__nom">{FOLDER_LABELS[type]}</span>
                <span className="jm-dossier__compte">{total}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Coque>
  );
}
