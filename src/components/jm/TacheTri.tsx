import { useEffect, useState } from "react";
import { toast } from "sonner";
import { assistantTask } from "@/functions/assistant";
import { xlsxBlob, type Cellule } from "@/lib/xlsx-export";

// Tri de CV mené par l'assistant : le plan à valider, puis l'avancement et le classement.

export type PlanTri = {
  documents: { id: string; fileName: string }[];
  axes: { label: string; weight: number }[];
  consigne: string;
  etapes: string[];
};

export function PlanTriDetail({ plan }: { plan: PlanTri }) {
  return (
    <div className="jmc-plan">
      <p className="jmc-plan__titre">Ce que je vais faire</p>
      <ol className="jmc-plan__etapes">
        {plan.etapes.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ol>
      <p className="jmc-plan__titre">
        {plan.documents.length} CV concerné{plan.documents.length > 1 ? "s" : ""}
      </p>
      <ul className="jmc-pj">
        {plan.documents.map((d) => (
          <li key={d.id}>
            <span aria-hidden="true">📎</span> {d.fileName}
          </li>
        ))}
      </ul>
      <p className="jmc-plan__titre">Notation</p>
      <p className="jmc-plan__texte">
        {plan.axes.map((a) => `${a.label} ${a.weight} %`).join(" · ")}
        {plan.consigne ? (
          <>
            <br />
            Consigne : {plan.consigne}
          </>
        ) : null}
      </p>
      <p className="jmc-plan__note">
        Chaque CV part seul, sans les noms. Les axes se règlent dans Paramètres › Notation.
      </p>
    </div>
  );
}

type Vue = Awaited<ReturnType<typeof assistantTask>>;

export function CarteTache({ id }: { id: string }) {
  const [vue, setVue] = useState<Vue | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    async function lire() {
      try {
        const v = await assistantTask({ data: { id } });
        if (!actif) return;
        setVue(v);
        setErreur(null);
        if (v.status === "en_cours") minuterie = setTimeout(() => void lire(), 2000);
      } catch (error) {
        if (!actif) return;
        setErreur(error instanceof Error ? error.message : "Tâche introuvable.");
      }
    }
    void lire();
    return () => {
      actif = false;
      if (minuterie) clearTimeout(minuterie);
    };
  }, [id]);

  if (erreur) return <p className="jmc-carte__alerte">{erreur}</p>;
  if (!vue) return <p className="jmc-tache__etat">Lecture de la tâche…</p>;

  const fini = vue.status !== "en_cours";
  const notes = vue.results.filter((r) => !r.erreur).length;
  const etapes = [
    { label: `Lire et noter les CV (${vue.done} sur ${vue.total})`, fait: vue.done >= vue.total },
    { label: "Classer les candidatures", fait: vue.status === "terminee" },
    { label: "Préparer le tableau Excel", fait: vue.status === "terminee" },
  ];
  const enCours = etapes.findIndex((e) => !e.fait);

  return (
    <section className="jmc-tache" aria-label="Tri des CV">
      <div className="jmc-tache__tete">
        <p>Tri de {vue.total} CV</p>
        <span data-statut={vue.status}>
          {vue.status === "en_cours"
            ? "En cours"
            : vue.status === "terminee"
              ? "Terminé"
              : "Interrompu"}
        </span>
      </div>
      <div
        className="jmc-tache__barre"
        role="progressbar"
        aria-label="Avancement du tri"
        aria-valuemin={0}
        aria-valuemax={vue.total}
        aria-valuenow={vue.done}
      >
        <i style={{ width: `${vue.total ? (vue.done / vue.total) * 100 : 0}%` }} />
      </div>
      <ol className="jmc-tache__etapes">
        {etapes.map((e, i) => (
          <li
            key={e.label}
            data-etat={e.fait ? "fait" : i === enCours && !fini ? "encours" : "attente"}
          >
            <span aria-hidden="true">{e.fait ? "✓" : i === enCours && !fini ? "◌" : "○"}</span>
            {e.label}
          </li>
        ))}
      </ol>
      {vue.error ? <p className="jmc-carte__alerte">{vue.error}</p> : null}

      {vue.status === "terminee" ? (
        <>
          {vue.synthese ? <p className="jmc-tache__synthese">{vue.synthese}</p> : null}
          <div className="jmc-tache__tableau">
            <table>
              <caption className="jm-sr">Classement des CV</caption>
              <thead>
                <tr>
                  <th scope="col">Rang</th>
                  <th scope="col">Candidat</th>
                  <th scope="col">Score</th>
                  <th scope="col">Points forts</th>
                  <th scope="col">À vérifier</th>
                </tr>
              </thead>
              <tbody>
                {vue.results.map((r, i) => (
                  <tr key={r.documentId} data-erreur={r.erreur ? true : undefined}>
                    <td>{r.erreur ? "·" : i + 1}</td>
                    <th scope="row">
                      {r.candidat || "Candidat"}
                      <span>{r.fichier}</span>
                    </th>
                    <td>{r.erreur ? "·" : `${r.total}/100`}</td>
                    <td>{r.erreur ?? r.forces.join(" · ")}</td>
                    <td>{r.vigilances.join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="jmc-boutons">
            <button
              type="button"
              className="jm-btn"
              disabled={!notes}
              onClick={() => telecharger(vue)}
            >
              Télécharger le tableau Excel
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

// Le classeur est fabriqué ici, dans le navigateur : il contient les vrais noms et n'est jamais
// envoyé ni écrit sur le serveur.
function telecharger(vue: Vue) {
  try {
    const entete: Cellule[] = [
      "Rang",
      "Candidat",
      "Fichier",
      "Score /100",
      ...vue.axes.map((a) => `${a.label} (${a.weight} %)`),
      "Points forts",
      "Points à vérifier",
      "Synthèse",
    ];
    let rang = 0;
    const lignes: Cellule[][] = vue.results.map((r) => [
      r.erreur ? null : ++rang,
      r.candidat || "",
      r.fichier,
      r.erreur ? null : r.total,
      ...vue.axes.map((a) => (r.erreur ? null : (r.scores[a.id] ?? null))),
      r.forces.join("\n"),
      r.vigilances.join("\n"),
      r.erreur ?? r.synthese,
    ]);
    const date = new Date().toLocaleDateString("fr-FR");
    const blob = xlsxBlob(
      [
        {
          nom: "Classement",
          lignes: [entete, ...lignes],
          largeurs: [7, 26, 30, 10, ...vue.axes.map(() => 14), 45, 40, 55],
        },
        {
          nom: "Méthode",
          lignes: [
            ["Élément", "Détail"],
            ["Date du tri", date],
            ["Pondération", vue.axes.map((a) => `${a.label} ${a.weight} %`).join(", ")],
            ["Consigne", vue.consigne || "Aucune"],
            ["Synthèse", vue.synthese ?? ""],
            [
              "Méthode",
              "Chaque CV a été noté par l'IA sans les noms (version relue et masquée), axe par axe ; le score et le classement sont calculés par l'application. Un tri d'aide à la décision : les entretiens décident.",
            ],
          ],
          largeurs: [18, 100],
        },
      ],
      { titre: "Tri de CV", organisation: vue.organisation },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tri-cv-${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    toast.error("Le tableau n'a pas pu être préparé.");
  }
}
