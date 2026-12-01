# Jean-Michel — passerelle de pseudonymisation locale (Signarama Montpellier)

Remplace les noms par des étiquettes (`[PERSONNE_1]`…) avant d'envoyer un texte à une IA, garde la table de correspondance **en local**, fait valider le texte étiqueté par une personne, puis remet les vrais noms dans la réponse.

## Prérequis sur les postes
- **git** (2.29+ pour les tests SHA-256 ; le dépôt GitHub est en SHA-256).
- **Python 3.8+**, bibliothèque standard uniquement. Le lanceur `scripts/check-no-real-data.sh` essaie `python3` puis `python` (cas fréquent sous Windows). Sans Python, le hook refuse les commits (code 2) : il ne laisse jamais passer « par défaut ».
- Un shell POSIX (`sh`) : fourni par Git Bash sous Windows.

## Démarrage
Tant que la PR n°1 (harnais) n'est pas fusionnée, les scripts n'existent que sur la branche `chore/harnais-ia` :
```sh
git clone -b chore/harnais-ia https://github.com/Annayia-04/Jean-Michel-Co.git
```
Après la fusion, un clone normal suffit :
```sh
git clone https://github.com/Annayia-04/Jean-Michel-Co.git
```
Puis, une fois par clone :
```sh
cd Jean-Michel-Co
sh scripts/install-hooks.sh                  # active le hook pre-commit (n'écrase rien sans le dire)
python3 -m unittest discover tests/harness   # vérifie le harnais (« python » sous Windows)
```
Les vrais documents restent **hors de ce dossier, et hors du poste de développement si possible**. Travailler sur `data/fictif/`.

## Ce que vérifient les garde-fous
`sh scripts/check-no-real-data.sh` (fichiers indexés) ou `--all` (tout le dépôt) refuse les **chemins** interdits (données réelles, tables de correspondance, `runtime/`, secrets, documents/audio hors `data/fictif/`) et quelques motifs de secrets évidents. Codes : 0 = OK, 1 = interdit, 2 = erreur technique. Il ne vérifie **ni le contenu métier, ni l'historique git**. Détails : [`docs/SECURITE.md`](docs/SECURITE.md).

## Pour les IA et les humains
- Règles communes : [`AGENTS.md`](AGENTS.md) (importé par `CLAUDE.md`)
- Sécurité et données : [`docs/SECURITE.md`](docs/SECURITE.md)
- Collaboration, contrat de tâche, procédure admin : [`docs/WORKFLOW.md`](docs/WORKFLOW.md) · tâches : [`docs/TACHES.md`](docs/TACHES.md)
