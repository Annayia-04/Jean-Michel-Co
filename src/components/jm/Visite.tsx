import { useEffect, useState } from "react";

// Visite guidée de la maquette (écran 14) : trois étapes, ancrées en bas à gauche, une seule fois,
// jamais bloquante, rejouable. Elle ne recouvre rien : pas de voile, pas de modale — un simple
// encart qui explique l'écran où l'on est déjà.

const ETAPES = [
  {
    titre: "Déposez, je m'occupe du reste",
    texte:
      "Un PDF, un Word, un scan ou une photo. Le texte est lu sur cet ordinateur, jamais envoyé tel quel.",
  },
  {
    titre: "Vérifiez les noms",
    texte:
      "Chaque personne et chaque entreprise devient une étiquette. Les extraits du document restent à gauche : la décision se prend sur pièce.",
  },
  {
    titre: "Remettez les vrais noms",
    texte:
      "La réponse de l'IA revient étiquetée ; les noms reviennent ici, sur votre machine. La table de correspondance ne sort pas du poste.",
  },
] as const;

const CLE = "jm:visite-vue";

export function Visite() {
  const [etape, setEtape] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(CLE)) setVisible(true);
    } catch {
      // Stockage indisponible : on ne montre pas la visite plutôt que de la répéter à chaque visite.
    }
  }, []);

  function terminer() {
    setVisible(false);
    try {
      localStorage.setItem(CLE, "1");
    } catch {
      // Sans stockage, la visite reviendra : ce n'est pas grave, elle ne bloque rien.
    }
  }

  function rejouer() {
    setEtape(0);
    setVisible(true);
  }

  if (!visible) {
    return (
      <button type="button" className="jm-lien-visite" onClick={rejouer}>
        Revoir la visite
      </button>
    );
  }

  const courante = ETAPES[etape] ?? ETAPES[0];

  return (
    <aside className="jm-visite" aria-label="Visite guidée">
      <p className="jm-visite__compte">
        Visite {etape + 1} / {ETAPES.length}
      </p>
      <p className="jm-visite__titre">{courante.titre}</p>
      <p className="jm-visite__texte">{courante.texte}</p>
      <div className="jm-visite__actions">
        <button type="button" className="jm-visite__lien" onClick={terminer}>
          Passer
        </button>
        {etape > 0 ? (
          <button
            type="button"
            className="jm-visite__lien"
            onClick={() => setEtape((n) => Math.max(0, n - 1))}
          >
            Précédent
          </button>
        ) : null}
        <button
          type="button"
          className="jm-visite__suivant"
          onClick={() => (etape + 1 < ETAPES.length ? setEtape(etape + 1) : terminer())}
        >
          {etape + 1 < ETAPES.length ? "Suivant" : "C'est parti"}
        </button>
      </div>
    </aside>
  );
}
