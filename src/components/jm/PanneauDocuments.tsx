import { Link } from "@tanstack/react-router";
import { DOC_TYPES, FOLDER_LABELS } from "@/lib/sas";

// Colonne de commandes de la maquette V2 : l'en-tête du profil, la section « À vérifier » quand un
// document attend une relecture, puis tous les documents rangés. Un seul contenu, deux écrans.

export type DocumentRange = {
  id: string;
  fileName: string;
  docType: keyof typeof DOC_TYPES;
  createdAt: string | Date;
};

export function PanneauDocuments({
  documents,
  aVerifier,
}: {
  documents: DocumentRange[];
  // Document en cours de relecture : il n'est pas encore rangé, il vit en mémoire du serveur.
  aVerifier?: { titre: string; dossier: string; restants: number } | null;
}) {
  return (
    <>
      <header className="jm-panneau__tete">
        <span className="jm-panneau__avatar" aria-hidden="true">
          JM
        </span>
        <span>
          <b>Jean Michel</b>
          <i>
            {aVerifier ? "1 à vérifier · " : ""}
            {documents.length} document{documents.length > 1 ? "s" : ""}
          </i>
        </span>
      </header>

      <div className="jm-panneau__corps">
        {aVerifier ? (
          <section className="jm-section" aria-labelledby="a-verifier">
            <p className="jm-panneau__titre" id="a-verifier">
              À vérifier <span>1</span>
            </p>
            <Link to="/sas" className="jm-ligne jm-ligne--attente">
              <span className="jm-liste__no" aria-hidden="true">
                01
              </span>
              <span className="jm-liste__nom">{aVerifier.titre}</span>
              <span className="jm-liste__dossier">{aVerifier.dossier}</span>
              <span className="jm-pastille jm-pastille--attente">
                {aVerifier.restants > 0 ? `${aVerifier.restants} à confirmer` : "À valider"}
              </span>
            </Link>
          </section>
        ) : null}

        <section aria-labelledby="tous">
          <p className="jm-panneau__titre" id="tous">
            Tous <span>{documents.length}</span>
          </p>
          {documents.length === 0 ? (
            <p className="jm-panneau__vide">Aucun document rangé pour le moment.</p>
          ) : (
            <ul className="jm-liste">
              {documents.map((document, index) => (
                <li key={document.id}>
                  {/* La ligne entière ouvre le document : sans cela, la liste se contentait de
                      nommer des fichiers qu'on ne pouvait pas relire. */}
                  <Link
                    to="/document/$id"
                    params={{ id: document.id }}
                    className="jm-liste__lien"
                  >
                    <span className="jm-liste__no" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="jm-liste__nom">{document.fileName}</span>
                    <span className="jm-liste__dossier">
                      {FOLDER_LABELS[document.docType] ?? DOC_TYPES.autre}
                    </span>
                    <span className="jm-sr">Ouvrir le document</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
