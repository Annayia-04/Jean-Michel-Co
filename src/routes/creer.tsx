import { createFileRoute, Link } from "@tanstack/react-router";
import { Coque } from "@/components/jm/Coque";
import { PanneauDocuments } from "@/components/jm/PanneauDocuments";
import { sasListStored } from "@/functions/sas";
import { tplList } from "@/functions/templates";

// Écran 10 de la maquette : créer un document. Deux chemins réels, aucun gabarit inventé :
//   - depuis un modèle fabriqué à partir d'un contrat déjà rangé (aucune IA, remplissage local) ;
//   - avec l'assistant, sur une demande préparée qui produit un document à compléter.
// L'ancien écran « Contrats » mélangeait les deux et renvoyait vers un portail disparu.
export const Route = createFileRoute("/creer")({
  loader: async () => ({ documents: await sasListStored(), modeles: await tplList() }),
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Créer un contrat depuis un modèle enregistré, ou demander à l'assistant un avenant ou un nouveau contrat.",
      },
    ],
  }),
  component: Creer,
});

const DEMANDES = [
  {
    demande: "avenant_cdi",
    type: "contrat_travail",
    titre: "Un avenant de passage en CDI",
    texte:
      "À partir d'un contrat en CDD déjà déposé : l'avenant reprend les étiquettes du document.",
  },
  {
    demande: "dupliquer_contrat",
    type: "contrat_travail",
    titre: "Un contrat pour un nouveau salarié",
    texte: "Le même contrat, avec les champs à compléter pour la nouvelle personne.",
  },
] as const;

function Creer() {
  const { documents, modeles } = Route.useLoaderData();

  return (
    <Coque commandes={<PanneauDocuments documents={documents} />} pastille={documents.length}>
      <p className="jm-bord__head">
        Créer <span>· un modèle, ou une demande à l'assistant</span>
      </p>

      <section className="jm-fiche" aria-labelledby="modeles">
        <h2 id="modeles" className="jm-fiche__titre">
          Depuis un modèle
        </h2>
        <p className="jm-fiche__aide">
          Un modèle est fabriqué une fois pour toutes à partir d'un contrat déjà rangé : ses données
          de salarié sont retirées, seuls les champs à remplir restent. Aucune IA n'intervient.
        </p>
        {modeles.length === 0 ? (
          <p className="jm-fiche__aide">
            Aucun modèle pour le moment. Fabriquez-en un depuis un contrat stocké :{" "}
            <Link to="/documents" className="jm-lien">
              ouvrir les dossiers
            </Link>
            .
          </p>
        ) : (
          <ul className="jm-liste--pieces">
            {modeles.map((modele) => (
              <li key={modele.id} className="jm-piece">
                <div className="jm-piece__corps">
                  <p className="jm-piece__nom">{modele.name}</p>
                  <p className="jm-piece__meta">
                    {modele.fields} champ{modele.fields > 1 ? "s" : ""} à remplir
                  </p>
                </div>
                <Link to="/contrats/nouveau" search={{ modele: modele.id }} className="jm-btn">
                  Remplir le modèle
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="jm-fiche" aria-labelledby="zero">
        <h2 id="zero" className="jm-fiche__titre">
          De zéro
        </h2>
        <p className="jm-fiche__aide">
          Un document qui n'existe nulle part encore : on l'écrit ici, il passe par la même
          vérification qu'un contrat reçu.
        </p>
        <ul className="jm-liste--pieces">
          <li className="jm-piece">
            <div className="jm-piece__corps">
              <p className="jm-piece__nom">Écrire un brouillon</p>
              <p className="jm-piece__meta">Titre, catégorie, date d'effet, montant, corps</p>
            </div>
            <Link to="/brouillon" className="jm-btn jm-btn--clair">
              Écrire
            </Link>
          </li>
        </ul>
      </section>

      <section className="jm-fiche" aria-labelledby="assistant">
        <h2 id="assistant" className="jm-fiche__titre">
          Avec l'assistant
        </h2>
        <p className="jm-fiche__aide">
          Une demande préparée produit un texte à compléter, puis un export Word. Les noms restent
          masqués jusqu'à la restauration, sur cet ordinateur.
        </p>
        <ul className="jm-liste--pieces">
          {DEMANDES.map((action) => (
            <li key={action.demande} className="jm-piece">
              <div className="jm-piece__corps">
                <p className="jm-piece__nom">{action.titre}</p>
                <p className="jm-piece__meta">{action.texte}</p>
              </div>
              <Link
                to="/sas"
                search={{ demande: action.demande, type: action.type }}
                className="jm-btn jm-btn--clair"
              >
                Demander
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Coque>
  );
}
