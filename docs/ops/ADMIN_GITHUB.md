# Note d'administration GitHub (proposition, non appliquée)

Destinataire : la propriétaire du dépôt (Angélique ; compte propriétaire observé `Annayia-04`). Rien de ce document n'a été appliqué : toute modification des paramètres GitHub est une **action d'administration réservée à une personne explicitement autorisée**.

## 1. État relu en direct (2 décembre 2026)
| Élément | Observé |
|---|---|
| Dépôt | `Annayia-04/Jean-Michel-Co`, public ; objets Git au format **SHA-256** |
| `main` | `26ef51b5…ffc29`, non protégée (API : `protected: false`) |
| `dev` | `57c50f9e…91a8b`, non protégée |
| Ancêtre commun `main`/`dev` | Aucun (l'API répond « No common ancestor ») |
| Ruleset `Controles` (id 28478412) | `enforcement: disabled` ; cible `~ALL` ; 2 approbations ; signatures ; aucun check requis ; trois modes de fusion autorisés ; suppression bloquée pour toutes les branches |
| PR | PR n°1 fermée (harnais, fusionnée dans `main`) ; aucune autre au moment du contrôle |

**Ne pas activer `Controles` tel quel** : il cible toutes les branches, exige des signatures que l'équipe n'a peut-être pas, et son blocage de suppression empêche le nettoyage des branches de travail.

## 2. Règles proposées
### Pour `dev` et pour `main`
- Cible : `refs/heads/dev` et `refs/heads/main` uniquement (pas `~ALL`).
- **Require a pull request before merging** : 1 approbation d'une personne autre que l'auteur ; rejeter les approbations obsolètes après un nouveau push ; résolution des discussions requise.
- **Require status checks** : le check publié **`donnees-reelles`** (job de `.github/workflows/garde-fous.yml`, source GitHub Actions). Le nom exact vient d'une exécution réelle ; ne pas renommer le job sans mettre à jour cette règle.
- **Block force pushes** et **Restrict deletions** : activés (sur ces deux branches seulement).
- **Require code owner review** pour `.github/CODEOWNERS` : activé seulement si un second relecteur peut approuver ; sinon un seul compte propriétaire bloquerait ses propres PR.
- Signatures de commits : **non bloquantes** tant que la faisabilité pour toute l'équipe n'est pas vérifiée (Windows, clés).
- Méthode de fusion : squash seulement ; suppression automatique des branches fusionnées.

### Gouvernance des changements sensibles
`AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/`, `.githooks/`, `scripts/check*`, `tests/harness/`, `docs/ops/`, dépendances : relecture indépendante (voir `docs/ops/GOUVERNANCE.md`). **Bypass administratif** : réservé à la propriétaire, journalisé ici (date, motif) ; ne pas l'utiliser pour passer un check rouge.

## 3. Vérifier sans perturber le développement
1. Créer le ruleset en **Evaluate** (mode simulation) plutôt qu'en Active, s'il est disponible pour ce dépôt, et regarder « Rule Insights » pendant quelques PR.
2. Ouvrir une PR de test depuis une branche jetable avec **un fichier entièrement fictif refusé** (ex. `exports/test.csv`) : le check `donnees-reelles` doit passer au rouge et le bouton de fusion rester bloqué pour un contributeur ordinaire. **Ne jamais tester avec une vraie donnée.**
3. Tenter un push direct sur une branche jetable protégée : doit être refusé.

## 4. Séquence d'activation et retour arrière
1. Créer le ruleset (Evaluate) → 2. vérifier le nom du check dans une exécution réelle → 3. passer en Active pendant une période creuse (pas pendant une fusion en cours) → 4. surveiller une PR réelle.
**Retour arrière** si un check mal configuré bloque tout le monde : repasser l'enforcement du ruleset en *Disabled* (Settings → Rules → Rulesets), corriger le nom du check, ré-activer. Consigner l'incident ici.

## 5. Ce que cette configuration ne garantit pas
Elle n'empêche pas qu'une donnée réelle déjà poussée reste dans un dépôt **public** : la CI s'exécute après le push. La séparation des données et le hook local restent essentiels. Elle ne valide ni le produit ni la conformité juridique.
