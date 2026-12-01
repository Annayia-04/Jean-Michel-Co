# Sécurité et données

## Principe
Une IA envoie à son fournisseur tout ce qu'elle lit (fichiers, sorties de commandes). Donc **elle ne doit jamais avoir accès aux vraies données**.

## Zones
| Zone | Contenu | IA autorisée à lire ? | Git |
|---|---|---|---|
| `data/fictif/` | exemples inventés | Oui | Oui |
| `donnees-reelles/`, `Mon-Kit*/`, `CV-…`, `Contrats_…` | documents du client | **Non** | **Non** |
| `mapping/` (table de correspondance) | vrai nom ↔ étiquette | **Non** | **Non** |
| `.env`, `secrets/` | clés | **Non** | **Non** |
| Texte étiqueté **relu par une personne** | sortie de l'anonymisation | Oui | Non (par défaut) |

## Défense en profondeur
1. Règles écrites : `AGENTS.md`/`CLAUDE.md`.
2. Claude Code : `permissions.deny` dans `.claude/settings.json`. Autres outils (Codex, Cursor…) : pas d'équivalent versionné fiable → **ne pas ouvrir ces outils dans le dossier des vraies données** ; garder les vrais documents hors du dossier du dépôt (ex. `~/hors-depot/`).
3. `.gitignore` + hook `pre-commit` (`sh scripts/install-hooks.sh`).
4. CI `Garde-fous` sur chaque PR.
5. Protection de `main` côté GitHub (à activer par un admin : PR obligatoire, relecture, check `Garde-fous` requis).

## Si une donnée réelle a été committée
1. Prévenir l'équipe immédiatement. 2. Ne pas juste la supprimer dans un nouveau commit : l'historique la garde. 3. Réécrire l'historique / supprimer la branche (admin) et, si le dépôt a été poussé, considérer la donnée comme exposée.

## Fin du hackathon (3 décembre)
- [ ] Supprimer les vrais documents de toutes les machines et du Drive de travail
- [ ] Supprimer la table de correspondance
- [ ] Révoquer/tourner les clés API utilisées
- [ ] Vérifier `git log --all` : aucun fichier réel
- [ ] Confirmer à Charlène par écrit
