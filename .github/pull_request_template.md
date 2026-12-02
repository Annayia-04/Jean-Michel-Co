## Quoi et pourquoi
<!-- Un seul sujet. 2-3 phrases. PR vers `dev`. -->

## Tâche et exigences (voir `docs/TACHES.md`)
- ID de la tâche : …
- Exigences EF/ENF/CA ou règle du harnais visées : …
- Pour chaque exigence : conforme avec preuve / partiellement couvert / non couvert / report validé / non vérifié (une fonctionnalité ne réécrit pas son exigence pour se déclarer conforme)

## Fait par
- Opérateur humain : …
- [ ] Claude Code  - [ ] Hermes  - [ ] Codex  - [ ] Autre : …  — outil, version, modèle : …

## Vérifications (obligatoires)
- [ ] Aucune donnée réelle du client (CV, contrat, nom, e-mail…) dans le code, les tests, les logs, les fixtures ou cette PR
- [ ] Aucune table de correspondance, aucun état d'exécution, aucun secret committé
- [ ] Tests sur données **fictives** (`corpus-fictif/`) ; commandes lancées et résultat exact : …
- [ ] Charge sortante vérifiée si la PR touche l'envoi à une IA : texte pseudonymisé et validé, pas de repli brut, tous les canaux, approbation invalidée à toute modification
- [ ] Limites déclarées : ce qui n'a pas été vérifié, fonctions simulées, hypothèses
- [ ] Documentation et décisions mises à jour
- [ ] Aucun fichier de gouvernance (`AGENTS.md`, `.github/`, `scripts/check*`, `.claude/`, `docs/ops/`…) mêlé à une fonctionnalité

## Revue
- Relecteur (personne distincte de l'auteur) : …
- Statut de conformité produit : …
> Une CI verte du harnais ne signifie pas que le POC est conforme, ni que les permissions réelles des postes sont bonnes.
