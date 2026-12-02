import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Coque } from "@/components/jm/Coque";
import { PanneauDocuments } from "@/components/jm/PanneauDocuments";
import { sasBrouillon, sasListStored } from "@/functions/sas";

// Écran 11 de la maquette : le brouillon. On écrit un document de zéro — titre, catégorie, date
// d'effet, montant, corps — puis il rejoint le guichet commun : mise en forme Word, lecture,
// repérage des noms, relecture. Rien n'est conservé avant la validation.
export const Route = createFileRoute("/brouillon")({
  loader: () => sasListStored(),
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Écrire un contrat ou un courrier de zéro, puis le vérifier comme un document reçu avant de le ranger.",
      },
    ],
  }),
  component: Brouillon,
});

const CATEGORIES = ["Contrat de travail", "Avenant", "Devis", "Facture", "Courrier", "Autre"];

function Brouillon() {
  const documents = Route.useLoaderData();
  const naviguer = useNavigate();
  const [titre, setTitre] = useState("");
  const [categorie, setCategorie] = useState<string>(CATEGORIES[0] ?? "Contrat de travail");
  const [dateEffet, setDateEffet] = useState("");
  const [montant, setMontant] = useState("");
  const [corps, setCorps] = useState("");
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (titre.trim().length < 3) {
      toast.error("Donnez un titre au document.");
      return;
    }
    if (corps.trim().length < 20) {
      toast.error("Le corps du document est trop court.");
      return;
    }
    setEnvoi(true);
    try {
      const apercu = await sasBrouillon({
        data: { titre, categorie, dateEffet, montant, corps },
      });
      // L'aperçu traverse la navigation : le guichet a déjà fait son travail, on ne le refait pas.
      sessionStorage.setItem("jm:brouillon-preview", JSON.stringify(apercu));
      void naviguer({ to: "/sas" });
    } catch (erreur) {
      const message = erreur instanceof Error ? erreur.message : "Enregistrement impossible.";
      toast.error(message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Coque commandes={<PanneauDocuments documents={documents} />} pastille={documents.length}>
      <p className="jm-bord__head">
        Brouillon <span>· écrire un document, puis le vérifier</span>
      </p>

      <form className="jm-fiche" onSubmit={envoyer} aria-labelledby="brouillon">
        <h2 id="brouillon" className="jm-fiche__titre">
          Le document
        </h2>
        <p className="jm-fiche__aide">
          Ce que vous écrivez ici ne quitte pas l'ordinateur. Les noms seront repérés comme dans un
          contrat reçu, et vous les validerez avant tout envoi.
        </p>

        <div className="jm-champ">
          <label htmlFor="titre">Titre</label>
          <input
            id="titre"
            name="titre"
            value={titre}
            onChange={(e) => setTitre(e.target.value)}
            placeholder="Contrat de travail — CDI"
            maxLength={200}
            required
          />
        </div>

        <div className="jm-champs">
          <div className="jm-champ">
            <label htmlFor="categorie">Catégorie</label>
            <select
              id="categorie"
              name="categorie"
              value={categorie}
              onChange={(e) => setCategorie(e.target.value)}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="jm-champ">
            <label htmlFor="dateEffet">Date d'effet</label>
            <input
              id="dateEffet"
              name="dateEffet"
              type="date"
              value={dateEffet}
              onChange={(e) => setDateEffet(e.target.value)}
            />
          </div>

          <div className="jm-champ">
            <label htmlFor="montant">Montant</label>
            <input
              id="montant"
              name="montant"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
              placeholder="2 300 € brut mensuel"
              maxLength={40}
            />
          </div>
        </div>

        <div className="jm-champ">
          <label htmlFor="corps">Corps du document</label>
          <textarea
            id="corps"
            name="corps"
            value={corps}
            onChange={(e) => setCorps(e.target.value)}
            rows={12}
            placeholder="Entre les soussignés…"
            maxLength={20000}
            required
          />
          <p className="jm-champ__aide">
            {corps.trim().length} caractère{corps.trim().length > 1 ? "s" : ""} · 20 000 maximum
          </p>
        </div>

        <div className="jm-fiche__actions">
          <button type="submit" className="jm-btn" disabled={envoi}>
            {envoi ? "Mise en forme…" : "Passer à la vérification"}
          </button>
          <button
            type="button"
            className="jm-btn jm-btn--clair"
            onClick={() => {
              setTitre("");
              setDateEffet("");
              setMontant("");
              setCorps("");
            }}
            disabled={envoi}
          >
            Vider
          </button>
        </div>
      </form>
    </Coque>
  );
}
