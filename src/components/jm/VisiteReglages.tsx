import { useEffect, useState } from "react";

// Visite guidée des réglages : même encart que la visite d'accueil (écran 14), mais chaque étape
// amène à la section qu'elle décrit. Une fois, jamais bloquante, rejouable. Rien n'est masqué :
// la visite éclaire, elle ne cache pas l'écran.

const ETAPES = [
  {
    ancre: null,
    titre: "La mise en service est à droite",
    texte:
      "Six étapes, une par réglage qui compte. Tant qu'une ligne est en pointillé, l'outil fonctionne mais il vous manque quelque chose : chaque intitulé est un lien vers sa section.",
  },
  {
    ancre: "organisation",
    titre: "Qui vous êtes",
    texte:
      "Le nom affiché et le contexte métier. Ce contexte part à l'IA avec chaque demande : il cadre ses réponses. Aucune donnée personnelle ici.",
  },
  {
    ancre: "ia",
    titre: "Quelle intelligence, et où",
    texte:
      "Deux chemins : le modèle local, qui ne fait sortir aucun octet, ou une clé OpenAI. Le choix se voit à chaque envoi — l'application ne décide pas à votre place.",
  },
  {
    ancre: "gmail",
    titre: "La boîte e-mail",
    texte:
      "Facultative. Si vous la connectez, les pièces jointes deviennent des propositions : rien n'entre dans les dossiers sans votre validation.",
  },
  {
    ancre: "securite",
    titre: "La double authentification",
    texte:
      "Recommandée, obligatoire pour un vrai déploiement. Un code à la connexion, par application ou par e-mail de secours.",
  },
] as const;

const CLE = "jm:visite-reglages";

export function VisiteReglages() {
  const [etape, setEtape] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(CLE)) setVisible(true);
    } catch {
      // Stockage indisponible : on ne répète pas la visite à chaque ouverture.
    }
  }, []);

  function terminer() {
    setVisible(false);
    try {
      localStorage.setItem(CLE, "1");
    } catch {
      // Sans stockage, la visite reviendra : elle ne bloque rien.
    }
  }

  function aller(index: number) {
    setEtape(index);
    const ancre = ETAPES[index]?.ancre;
    if (!ancre) return;
    const cible = document.getElementById(ancre);
    // `block: "center"` garde la section visible sous l'encart, qui occupe le coin bas-gauche.
    cible?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  if (!visible) {
    return (
      <button type="button" className="jm-lien-visite" onClick={() => aller(0)}>
        Revoir la visite des réglages
      </button>
    );
  }

  const courante = ETAPES[etape] ?? ETAPES[0];
  const derniere = etape + 1 >= ETAPES.length;

  return (
    <aside className="jm-visite" aria-label="Visite guidée des réglages">
      <p className="jm-visite__compte">
        Réglages {etape + 1} / {ETAPES.length}
      </p>
      <p className="jm-visite__titre">{courante.titre}</p>
      <p className="jm-visite__texte">{courante.texte}</p>
      <div className="jm-visite__actions">
        <button type="button" className="jm-visite__lien" onClick={terminer}>
          Passer
        </button>
        {etape > 0 ? (
          <button type="button" className="jm-visite__lien" onClick={() => aller(etape - 1)}>
            Précédent
          </button>
        ) : null}
        <button
          type="button"
          className="jm-visite__suivant"
          onClick={() => (derniere ? terminer() : aller(etape + 1))}
        >
          {derniere ? "Terminer" : "Suivant"}
        </button>
      </div>
    </aside>
  );
}
