import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AccueilJeanMichel } from "@/components/accueil-jean-michel/AccueilJeanMichel";
import { confierFichiers } from "@/lib/fichiers-en-attente";
import { promesseDepot } from "@/lib/sas";

// Accueil « seuil » : l'écran validé le 2 décembre (Jean-Michel-accueil/accueil-jean-michel, copié
// dans src/components/accueil-jean-michel par le lot C du ticket DA). Il est rendu **sans AppShell**
// — l'accueil est plein écran — et ne porte aucune logique métier : les deux rappels `onFichiers` /
// `onQuestion` ouvrent l'assistant, qui masque et montre avant tout envoi.
// La visite guidée n'est pas ici : elle attend que l'accueil soit passé et vit dans `Coque`
// (arbitrage de la propriétaire du 2/12 : on ne la montre pas par-dessus l'accueil).
// La salutation n'est jamais portée par l'enseigne seule : le titre lu est le `h1` masqué du composant.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      {
        name: "description",
        content:
          "Posez une question sur un document, ou déposez-le : il est pseudonymisé sur cet ordinateur avant toute lecture par une IA.",
      },
    ],
  }),
  component: Accueil,
});

// Comme dans l'assistant : 10 documents au plus par demande.
const MAX_FICHIERS = 10;

function Accueil() {
  const { user, iaLocale } = Route.useRouteContext();
  const navigate = useNavigate();
  const prenom = user?.name?.split(" ")[0] ?? "vous";

  // Les fichiers passent en mémoire seulement ; l'assistant ouvre leur relecture sans changer de page.
  function ouvrirAvecFichiers(liste: File[]) {
    if (!liste.length) return;
    if (liste.length > MAX_FICHIERS) {
      toast.error(
        `${MAX_FICHIERS} documents au plus : seuls les ${MAX_FICHIERS} premiers sont retenus.`,
      );
    }
    confierFichiers(liste.slice(0, MAX_FICHIERS));
    void navigate({ to: "/assistant" });
  }

  // La demande libre est confiée à l'assistant, qui la masque et la montre avant tout envoi : on la
  // dépose en mémoire de session seulement, jamais sur le disque (le texte d'origine ne s'écrit pas).
  function ouvrirAvecQuestion(question: string) {
    const texte = question.trim();
    if (!texte) return;
    try {
      sessionStorage.setItem("jm:demande", texte);
    } catch {
      // Stockage indisponible (navigation privée) : la demande n'est simplement pas reprise.
    }
    void navigate({ to: "/assistant" });
  }

  return (
    <AccueilJeanMichel
      prenom={prenom}
      // P1 : la mention dit où partent les documents (IA du poste ou service extérieur),
      // au lieu d'une promesse fixe (« Rien ne quitte cet ordinateur »).
      mention={promesseDepot(iaLocale)}
      // P10 : pas de raccourci de tri de CV pendant la démo (tri en lot coupé).
      raccourcis={["Relire un contrat", "Analyser un devis", "Relire un CV"]}
      onFichiers={ouvrirAvecFichiers}
      onQuestion={ouvrirAvecQuestion}
      // Entrer dans l'espace de travail sans déposer ni demander : c'est le même bouton que la
      // maquette d'origine, et il manquait depuis le nouvel accueil.
      onEntrer={() => void navigate({ to: "/anonymiser" })}
    />
  );
}
