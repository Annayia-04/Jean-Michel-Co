import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Coque } from "@/components/jm/Coque";
import { sasListStored } from "@/functions/sas";
import { confierFichier } from "@/lib/depot";
import { DOC_TYPES, FOLDER_LABELS, SAS_ACCEPT, SAS_FORMATS_LABEL } from "@/lib/sas";
import { MAX_FILE_MB } from "@/lib/candidate-types";

// Écran 3 de la maquette V2 : « Anonymiser », vide. La feuille propose le dépôt, la colonne de
// droite garde les documents déjà rangés. Le fichier choisi est confié au parcours du Sas
// (src/lib/depot.ts) qui enchaîne lecture, étiquetage, vérification.
export const Route = createFileRoute("/anonymiser")({
  loader: () => sasListStored(),
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Déposez un contrat, un devis ou un CV : les noms sont masqués avant toute lecture, sur cet ordinateur.",
      },
    ],
  }),
  component: Anonymiser,
});

function Anonymiser() {
  const documents = Route.useLoaderData();
  const navigate = useNavigate();
  const [survol, setSurvol] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  function recevoir(fichier: File | undefined) {
    if (!fichier) return;
    if (fichier.size > MAX_FILE_MB * 1024 * 1024) {
      setRefus(`Fichier trop lourd : ${MAX_FILE_MB} Mo au maximum.`);
      return;
    }
    setRefus(null);
    confierFichier(fichier);
    void navigate({ to: "/sas" });
  }

  return (
    <Coque
      commandes={
        <>
          <header className="jm-panneau__tete">
            <span className="jm-panneau__avatar" aria-hidden="true">
              JM
            </span>
            <span>
              <b>Jean Michel</b>
              <i>
                {documents.length} document{documents.length > 1 ? "s" : ""} rangé
                {documents.length > 1 ? "s" : ""}
              </i>
            </span>
          </header>
          <div className="jm-panneau__corps">
            <p className="jm-panneau__titre">
              Tous <span>{documents.length}</span>
            </p>
            {documents.length === 0 ? (
              <p className="jm-panneau__vide">Aucun document rangé pour le moment.</p>
            ) : (
              <ul className="jm-liste">
                {documents.map((document, index) => (
                  <li key={document.id}>
                    <span className="jm-liste__no" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="jm-liste__nom">{document.fileName}</span>
                    <span className="jm-liste__dossier">
                      {FOLDER_LABELS[document.docType] ?? DOC_TYPES.autre}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      }
    >
      <p className="jm-bord__head">
        Espace de travail <span>· glissez un fichier n'importe où</span>
      </p>

      <label
        className="jm-drop"
        data-survol={survol}
        onDragOver={(e) => {
          e.preventDefault();
          setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => {
          e.preventDefault();
          setSurvol(false);
          recevoir(e.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          accept={SAS_ACCEPT}
          className="jm-sr"
          onChange={(e) => {
            recevoir(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <span className="jm-drop__icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 15V4m0 0 4 4m-4-4L8 8M4 20h16"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <p className="jm-drop__titre">Déposez un PDF, un Word, un scan ou une photo</p>
        <p className="jm-drop__sous">
          Vos noms sont masqués, la lecture se fait ici. Rien ne part sur le réseau.
        </p>
        <span className="jm-drop__bouton">Parcourir les fichiers</span>
        <p className="jm-drop__formats">
          {SAS_FORMATS_LABEL} · {MAX_FILE_MB} Mo max
        </p>
        {refus ? (
          <p className="jm-drop__formats" style={{ color: "var(--alert)" }} role="alert">
            {refus}
          </p>
        ) : null}
      </label>
    </Coque>
  );
}
