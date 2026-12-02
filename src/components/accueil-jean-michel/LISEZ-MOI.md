# Accueil Jean Michel : composant React à intégrer

Écran d'accueil validé le 2 décembre 2026, d'après la maquette `prototypes/jean-michel.html`.
Le composant fonctionne seul : il n'a besoin que de React (18 ou 19). Aucune autre bibliothèque.

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| `AccueilJeanMichel.tsx` | Le composant de l'accueil |
| `LogoJeanMichel.tsx` | Le logo Jean-Michel (vectoriel) |
| `accueil-jean-michel.css` | Le style, entièrement rangé sous `.jm-accueil` : il ne touche pas au reste de l'application |
| `polices/jm-sans.woff2`, `polices/jm-serif.woff2` | Les polices JM Sans et JM Serif |

## Intégration (projet sudvo : TanStack Start, Vite, Tailwind)

1. Copier tout le dossier `accueil-jean-michel` dans `src/components/`.
2. L'afficher dans la page voulue, sans `AppShell` (l'accueil est en plein écran, choix voulu) :

```tsx
import { useNavigate } from "@tanstack/react-router";
import { AccueilJeanMichel } from "@/components/accueil-jean-michel/AccueilJeanMichel";

function Accueil() {
  const navigate = useNavigate();
  return (
    <AccueilJeanMichel
      prenom="Charlène"
      onFichiers={(fichiers) => {
        // ouvrir l'écran de travail et lancer l'anonymisation de ces fichiers
      }}
      onQuestion={(question) => {
        // ouvrir l'écran de travail et y poursuivre la conversation avec cette question
      }}
    />
  );
}
```

Le CSS et les polices sont importés par le composant lui-même : Vite s'en charge, rien à ajouter.

## Réglages (props)

| Prop | Par défaut | Effet |
|---|---|---|
| `prenom` | `"Charlène"` | Prénom écrit dans l'enseigne néon (le point final est ajouté) |
| `theme` | suit `<html class="dark">` | `"clair"` ou `"sombre"` pour l'imposer. En sombre, l'enseigne dit « Bonsoir », en clair « Bonjour » |
| `onFichiers` | aucun | Reçoit les fichiers déposés n'importe où sur la page ou choisis avec « Choisir un fichier » |
| `onQuestion` | aucun | Reçoit la question envoyée par la flèche ou Entrée. C'est à la page d'ouvrir l'écran suivant |
| `raccourcis` | Relire un contrat, Trier des CV, Analyser un devis | Un clic remplit la barre de question |
| `afficherLogo` | `true` | Logo en haut à gauche |

## Comportements repris de la maquette

- Enseigne néon « Bonjour Charlène. » allumée d'un seul balayage, centrée entre les deux lignes du fond.
- « Déposez un fichier ici » | ou | « Écrivez votre question » : même contour ambre au survol de la zone de dépôt et quand on écrit la question.
- Glisser un fichier sur la page : la zone de dépôt s'allume et un voile indique où le lâcher.
- Barre de question : grandit avec le texte sans sortir de l'encart, puis défile ; Entrée envoie, Maj + Entrée passe à la ligne.
- Sur téléphone (moins de 760 px), les deux encarts passent l'un sous l'autre.
- Les animations s'arrêtent si l'ordinateur demande des mouvements réduits.

## À savoir

- Le code est vérifié avec TypeScript strict sur les types React de sudvo.
- Le rendu du composant n'a pas encore été comparé pixel par pixel à la maquette dans un navigateur : à regarder une fois intégré.
- La maquette de référence reste `prototypes/jean-michel.html` (testée par `tests/accueil.test.mjs`).
