import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Coque } from "@/components/jm/Coque";
import { sasLireDocument } from "@/functions/sas";
import { DOC_TYPES, FOLDER_LABELS } from "@/lib/sas";

// Ouverture d'un document rangé depuis la liste de la colonne de droite.
//
// On montre le **texte** du document, pas seulement un lien de téléchargement : la fenêtre de
// l'application ne sait pas afficher un PDF, et renvoyer l'utilisatrice vers son explorateur
// pour lire une pièce qu'elle a déjà déposée n'aurait pas de sens. Le fichier d'origine reste
// accessible en un clic, lui, quand il faut le transmettre tel quel.

export const Route = createFileRoute("/document/$id")({
  loader: async ({ params }) => sasLireDocument({ data: { id: params.id } }),
  head: () => ({ meta: [{ name: "description", content: "Lecture d'un document rangé." }] }),
  component: DocumentPage,
  errorComponent: () => (
    <Coque>
      <p className="jm-bord__head">Document</p>
      <p className="jm-fiche__aide">
        Ce document est introuvable — il a peut-être été supprimé ou mis à la corbeille.{" "}
        <Link to="/dossiers" className="jm-lien">
          Revenir aux dossiers
        </Link>
      </p>
    </Coque>
  ),
});

function DocumentPage() {
  const piece = Route.useLoaderData();
  const router = useRouter();
  const dossier = FOLDER_LABELS[piece.docType] ?? DOC_TYPES.autre;
  const date = new Date(piece.createdAt).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const ko = Math.max(1, Math.round(piece.octets / 1024));

  return (
    <Coque>
      <div className="jm-document__entete">
        <button type="button" className="jm-document__retour" onClick={() => router.history.back()}>
          ← Retour
        </button>
        <p className="jm-bord__head">
          {dossier} <span>· {date}</span>
        </p>
      </div>

      <h1 className="jm-document__titre">{piece.fileName}</h1>
      <p className="jm-fiche__aide">
        {ko} ko · texte {piece.origine} · {dossier.toLowerCase()}
      </p>

      <div className="jm-document__actions">
        {/* Pas de `target="_blank"` : WebView2 refuse d'ouvrir une seconde fenêtre, et le clic
            restait sans effet. Cette route écrit une copie de travail et la confie à Windows. */}
        <a href={`/api/sas-document/ouvrir/${piece.id}`} className="jm-btn">
          Ouvrir le fichier d'origine
        </a>
        <a href={`/api/sas-document/${piece.id}`} download className="jm-btn jm-btn--discret">
          Télécharger
        </a>
        <Link to="/dossiers" className="jm-btn jm-btn--discret">
          Tous les documents
        </Link>
      </div>

      {piece.texte ? (
        <article className="jm-document__texte" aria-label={`Texte de ${piece.fileName}`}>
          {piece.texte.split(/\n{1,}/).map((paragraphe, index) => (
            <p key={index}>{paragraphe}</p>
          ))}
        </article>
      ) : (
        <p className="jm-fiche__aide">
          Aucun texte n'a pu être lu dans ce document — c'est le cas d'un scan très dégradé. Le
          fichier d'origine reste ouvrable.
        </p>
      )}
    </Coque>
  );
}
