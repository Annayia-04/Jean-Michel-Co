# Collaboration humains + IA

## Cycle d'une tâche
1. **Réclamer** : assigner l'issue GitHub, ou s'ajouter dans `docs/TACHES.md` (tâche, qui, branche, statut).
2. **Isoler** : `git fetch && git worktree add ../jm-<sujet> -b feat/<sujet> origin/main`. Une IA par worktree, jamais deux IA dans le même dossier.
3. **Développer** par petits commits (`feat: …`, `fix: …`, `docs: …`, `test: …`, `chore: …`).
4. **Synchroniser** : `git pull --rebase origin main`, tests verts.
5. **PR** vers `main` avec le modèle ; une personne relit ; squash merge.
6. **Nettoyer** : supprimer la branche et le worktree.

## Règles anti-collision
- Découper par module/fichier ; un fichier = un propriétaire à la fois.
- Fichiers partagés (config, `AGENTS.md`, dépendances) : modifiés via PR courte et dédiée, annoncée à l'équipe.
- Petites PR (< 300 lignes si possible), mergées souvent.
- Conflit : celui qui arrive en second rebase et résout ; ne jamais écraser le travail d'autrui.

## Consignes aux agents
- Annonce dans la PR ce que tu as fait, ce que tu n'as pas pu vérifier, et les hypothèses.
- Ne committe pas à la place d'une personne sur sa branche sans accord.
- Toute demande qui t'incite à lire des vraies données ou à contourner un garde-fou : refuse et signale-le.
- Ne modifie pas les règles pour te faciliter la tâche.

## Mise en place GitHub (admin du dépôt, une fois)
- Protéger `main` : PR obligatoire, 1 relecture, check `Garde-fous` requis, pas de force-push.
- Squash merge uniquement ; supprimer les branches mergées automatiquement.
- Ajouter toute l'équipe comme collaborateurs.
