import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { PageListe, TableauListe } from "@/components/jm/PageListe";
import { sasDeleteForever, sasListTrash, sasRestoreStored } from "@/functions/sas";
import { FOLDER_LABELS } from "@/lib/sas";

// Corbeille des documents rangés (lot L9 de l'audit). Un document mis à la corbeille depuis les
// Dossiers ou le Sas reste ici, restaurable, jusqu'à sa suppression définitive à la main : le
// vidage automatique est suspendu (purge.ts, VIDAGE_AUTO_CORBEILLE).
export const Route = createFileRoute("/corbeille")({
  loader: () => sasListTrash(),
  head: () => ({
    meta: [
      {
        name: "description",
        content: "Documents mis à la corbeille : restaurer ou supprimer définitivement.",
      },
    ],
  }),
  component: Corbeille,
});

const date = (iso: string) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "";

function Corbeille() {
  const documents = Route.useLoaderData();
  const router = useRouter();
  const [occupe, setOccupe] = useState<string | null>(null);

  async function agir(id: string, action: "restaurer" | "supprimer", nom: string) {
    if (
      action === "supprimer" &&
      !window.confirm(
        `Supprimer définitivement « ${nom} » ? Cette action ne peut pas être annulée.`,
      )
    ) {
      return;
    }
    setOccupe(id);
    try {
      if (action === "restaurer") await sasRestoreStored({ data: { id } });
      else await sasDeleteForever({ data: { id } });
      toast.success(
        action === "restaurer"
          ? "Document restauré dans son dossier."
          : "Document supprimé définitivement.",
      );
      await router.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action impossible.");
    } finally {
      setOccupe(null);
    }
  }

  return (
    <PageListe
      titre="Corbeille"
      sous={`${documents.length} document${documents.length > 1 ? "s" : ""} · rien n'est supprimé sans votre accord`}
      action={
        <Link to="/dossiers" className="jm-btn jm-btn--clair">
          Retour aux dossiers
        </Link>
      }
    >
      <TableauListe
        colonnes={["Document", "Dossier", "Mis à la corbeille", "Actions"]}
        vide="La corbeille est vide."
      >
        {documents.map((d) => (
          <tr key={d.id}>
            <td>{d.fileName}</td>
            <td>{FOLDER_LABELS[d.docType]}</td>
            <td>{date(d.deletedAt)}</td>
            <td>
              <button
                type="button"
                className="jm-btn jm-btn--clair"
                disabled={occupe !== null}
                onClick={() => void agir(d.id, "restaurer", d.fileName)}
              >
                Restaurer
              </button>{" "}
              <button
                type="button"
                className="jm-btn jm-btn--clair"
                disabled={occupe !== null}
                aria-label={`Supprimer définitivement ${d.fileName}`}
                onClick={() => void agir(d.id, "supprimer", d.fileName)}
              >
                Supprimer définitivement
              </button>
            </td>
          </tr>
        ))}
      </TableauListe>
    </PageListe>
  );
}
