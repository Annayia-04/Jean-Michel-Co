# Gouvernance et responsabilités

Statut du document : **PROPOSITION** (2 décembre 2026), à valider par la propriétaire. Aucune approbation n'est inventée ici : une information manquante est marquée **À CONFIRMER**.

## Registre des intervenants
| Rôle | Identité consignée | Statut | Responsabilité |
|---|---|---|---|
| Propriétaire du dépôt | **Angélique**, désignée par l'utilisateur. Compte GitHub propriétaire observé : `Annayia-04` | Rattachement personnel de `Annayia-04` à Angélique : **À CONFIRMER** | Droits d'accès, protections, politique de fusion, livraison |
| Intégrateur technique | _à nommer_ | À CONFIRMER | Contrats entre lots, ordre des fusions, conflits, tenue de `docs/TACHES.md` |
| Référent fonctionnel | _à nommer_ | À CONFIRMER | Concordance avec les CDC, arbitrages, recette |
| Validation métier | Charlène (Signarama Montpellier) | Rôle donné par le brief ; **aucune validation obtenue à ce jour** | Besoin et acceptation cliente |
| Opérateur Hermes | _à identifier_ (sans demander de secrets) | À CONFIRMER | Outils utilisés, modèle, droits d'exécution, responsabilité humaine |
| Relecteur | Une personne **distincte de l'auteur** | À nommer par PR | Revue des protections et de la conformité |

## Qui peut quoi (proposition)
| Action | Qui décide / exécute | Revue indépendante |
|---|---|---|
| Modifier protections GitHub, rulesets, bypass | Propriétaire seule | Non applicable ; journaliser le changement dans `docs/ops/ADMIN_GITHUB.md` |
| Modifier `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/`, `.githooks/`, `scripts/check*`, `tests/harness/`, `.gitignore`, `.gitattributes`, `docs/ops/` | PR `chore:` dédiée | **Oui**, par une personne autre que l'auteur, avec approbation de la propriétaire (CODEOWNERS) |
| Modifier une référence normative (`docs/ops/REFERENCE_PROJET.md`) ou un périmètre de version | Référent fonctionnel + propriétaire | Oui |
| Ajouter ou mettre à jour une dépendance (`package.json`, `package-lock.json`, `src-tauri/Cargo.*`) | Auteur de la PR | Oui, avec justification (pas de service qui envoie du texte à l'extérieur) |
| Toucher au stockage, au chiffrement ou aux fonctions de sortie vers un fournisseur | Auteur de la PR | **Oui, obligatoire** |
| Fusionner vers `dev` | Intégrateur (ou propriétaire) | Une approbation humaine ≠ auteur |
| Publier une version stable, créer un tag `v*` (déclenche la construction de l'installeur) | Propriétaire | Oui |
| Fusionner `main` et `dev` (raccordement) | Lot distinct, décision explicite de la propriétaire | Oui (`docs/ops/RACCORDEMENT_HISTORIQUES.md`) |

## Revue indépendante quand l'outil pousse sous le compte de la propriétaire
Si les commits d'un agent sont poussés avec le compte `Annayia-04`, la PR n'a **pas** de revue indépendante par défaut (GitHub n'autorise pas l'auto-approbation). Dans ce cas :
1. une autre personne ayant un droit d'écriture relit la PR et l'approuve ;
2. à défaut, la PR reste ouverte et la modification sensible n'est pas fusionnée ;
3. l'approbation d'une commande par Hermes ou par une autre IA n'est **ni** une revue de PR **ni** une validation métier.

## Paternité et traçabilité
Les commits gardent un **auteur humain réel**. On ne conclut pas le modèle utilisé à partir du compte qui pousse : l'outil et le modèle se déclarent dans la description de PR et dans `docs/TACHES.md` (sans secret ni transcription brute). Aucune mémoire d'agent ne doit recopier de données de la cliente ni d'autres projets.

## Confirmations encore manquantes
- [ ] Rattachement `Annayia-04` ↔ Angélique, et son accord pour ce document
- [ ] Nom de l'intégrateur technique et du référent fonctionnel
- [ ] Identification de l'installation Hermes (produit, version, opérateur)
- [ ] Validation cliente des CDC v2.0 (statut du CDC : « à valider par la cliente »)
- [ ] Décision de la propriétaire sur les règles GitHub (`docs/ops/ADMIN_GITHUB.md`)
