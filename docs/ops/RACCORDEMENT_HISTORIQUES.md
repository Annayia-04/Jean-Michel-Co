# Raccordement des historiques `main` et `dev` : note de préparation

Statut : **PROPOSITION, lot distinct, non exécuté.** Aucune fusion, aucun reset, aucun force-push n'a été fait ni ne doit être fait sans autorisation explicite de la propriétaire.

## Constat (2 décembre 2026)
| Branche | Tête | Contenu |
|---|---|---|
| `main` | `26ef51b50d045eb4e42b956674c5bc3ea81a0d156c003e8cf2c4ee1fe86ffc29` | Harnais seul (fusion de la PR n°1), sans le code applicatif |
| `dev` | `57c50f9e4606a4754ec1f157acaa7a5e5d041ccd97752ae862f38b0730b91a8b` | Application (et, après la PR de ce lot, le harnais adapté) |

L'API GitHub répond « No common ancestor between main and dev » (404). C'est une **absence d'ancêtre commun**, pas un dépôt inaccessible. Conséquence : une PR `dev` → `main` n'est **pas** immédiatement disponible, et un `git merge` simple refuse d'unir deux historiques indépendants.

## Ce que fait la PR du lot harnais, et ce qu'elle ne fait pas
Elle porte **sélectivement** les fichiers du harnais de `main` vers une branche issue de `dev`, avec une PR normale vers `dev`. Elle **ne raccorde pas** les historiques : après sa fusion, `main` et `dev` restent indépendants.

## Objectif à décider
Choisir à quoi sert `main` : (a) branche stable de livraison à terme, (b) simple vitrine du harnais, (c) à supprimer plus tard. **Décision attendue de la propriétaire.**

## Options non destructives
1. **Fusion explicite d'historiques indépendants, dans une branche isolée** : `git checkout -b chore/raccordement dev`, puis `git merge --allow-unrelated-histories origin/main`, résolution fichier par fichier (harnais de `dev` prioritaire puisque déjà adapté), préservation de l'application et des deux historiques ; revue humaine du diff ; PR vers `dev`. Les deux historiques deviennent alors ancêtres de `dev`.
2. **`main` repart de `dev`** par une PR `dev` → `main` après l'option 1 ; aucun reset de `main`.
3. **Ne rien raccorder** : `dev` reste la seule branche vivante, `main` est gelée ; on documente ce choix.

## À ne pas faire
Reset de branche, force-push, remplacement complet de `main`, suppression de l'historique de la PR n°1, fusion automatique.

## Vérifications avant de décider
- `git merge-base origin/main origin/dev` (attendu : aucun résultat) ;
- relire les têtes juste avant d'agir (elles bougent) ;
- vérifier la compatibilité SHA-256 de la CI sur la branche de raccordement.

## Décisions attendues
- [ ] Rôle de `main` après raccordement
- [ ] Option retenue et date, hors période de démo
- [ ] Qui exécute (propriétaire ou personne autorisée) et qui relit
