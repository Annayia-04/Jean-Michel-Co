# Registre des outils IA

Une ligne par installation **effectivement utilisée**. Ne jamais présumer qu'un outil lit `AGENTS.md` : sans preuve, la colonne « preuve » dit NON VÉRIFIÉ. Aucun secret, aucune transcription brute, aucun contenu de mémoire d'agent ici. Mettre à jour par PR `chore:`.

| Opérateur humain | Outil / version / surface | Modèle et fournisseur | Tâche | Branche / worktree | Fichiers de contexte chargés | Accès fichiers / réseau | Compte GitHub (nom seul) | Droits de publication | Preuve / date |
|---|---|---|---|---|---|---|---|---|---|
| À CONFIRMER | Claude Code, session cloud (version non relevée), via l'application Claude | Anthropic (modèle de la session, non relevé ici) | Lot « harnais commun multi-IA » | `chore/harnais-commun-multi-ia`, worktree isolé | `CLAUDE.md` de `dev` chargé en début de session (observé le 2 déc.). Résolution de `@AGENTS.md` : NON VÉRIFIÉE (l'import n'existait pas encore) | Dépôt cloné, réseau via proxy ; pas de données réelles dans cet environnement | Aucun compte propre ; push possible seulement si autorisé | Aucune publication sans instruction explicite de l'utilisateur | Chargement de `CLAUDE.md` : observé 2 déc. 2026 ; reste NON VÉRIFIÉ |
| À IDENTIFIER | **Hermes** (produit et version à confirmer : l'hypothèse « Hermes Agent » n'est pas une preuve d'installation) | À CONFIRMER | Développement via Hermes (rapporté) | À CONFIRMER | À CONFIRMER : `.hermes.md` local ou fichier parent peut prendre la priorité selon la version ; ne pas supposer qu'il développe `@AGENTS.md` | À CONFIRMER | À CONFIRMER | À CONFIRMER | **NON VÉRIFIÉ** : aucune session Hermes lancée, aucun répertoire de configuration lu |
| À IDENTIFIER | Codex, Cursor, autres | À CONFIRMER | À CONFIRMER | À CONFIRMER | Codex lit `AGENTS.md` par conception, **à vérifier** sur la version installée | À CONFIRMER | À CONFIRMER | À CONFIRMER | NON VÉRIFIÉ |

## Hermes : ce qu'il faut recueillir (sans secret)
1. Produit et version utilisés ; opérateur humain responsable.
2. **Description non sensible** ou relevé expurgé des paramètres utiles : répertoire de travail, fichiers de contexte chargés, outils et connecteurs activés, mode d'approbation des commandes. **Jamais** le répertoire personnel complet de Hermes, `.env`, `auth.json`, `state.db`, sessions ou mémoires brutes.
3. Vérifier, avec une tâche fictive et une **sentinelle fictive**, quels fichiers de contexte sont réellement lus (un `.hermes.md` ou un fichier parent peut gagner sur `AGENTS.md`).
4. Documentation à confronter à la version installée : https://hermes-agent.nousresearch.com/docs/user-guide/configuration et https://hermes-agent.nousresearch.com/docs/user-guide/security.

## Profil de règles proposé pour Hermes (NON APPLIQUÉ)
À installer par l'opérateur, dans l'outil, **après autorisation explicite** ; ce dépôt ne modifie pas la configuration réelle de Hermes.
- Lire le même `AGENTS.md` canonique ; **pas de deuxième règlement `HERMES.md`**. Un adaptateur n'est ajouté que si son chargement et son renvoi vers les règles communes sont vérifiés.
- Pas de push sur `dev` ni `main` ; pas de force-push ; pas de désactivation des contrôles (hooks, CI, `--no-verify`) ; PR seulement, relue.
- Aucun accès au dossier des données de l'application, aux tables de correspondance, aux sessions, aux `.env*` et secrets.
- Aucune mutation administrative GitHub ; aucune publication autonome ; aucun tag `v*`.
- Pas d'appel à un modèle ni de téléchargement de modèle pour valider un changement ; pas de lancement de l'application sur un état réel.
- Chaque changement de modèle conserve la tâche, les références et ces interdictions ; ne pas recopier d'historique d'un autre projet ni de données de la cliente dans la mémoire de l'agent.

## Permissions de l'outil et garanties du système : deux choses distinctes
- **Outil** : `.claude/settings.json` ne configure que Claude Code. Il n'applique rien à Hermes ni à Codex.
- **Système** : une restriction sur quelques commandes n'est pas une isolation globale. Les accès indirects, les outils fichiers et les connecteurs doivent être vérifiés avec une **sentinelle fictive hors périmètre** dans un environnement dédié et autorisé (H-T12 : NON VÉRIFIÉ à ce jour). La protection robuste reste de **ne pas avoir les vraies données sur la machine ni dans le compte de développement**.
