# Jean-Michel — passerelle d'anonymisation locale (Signarama Montpellier)

Remplace les noms par des étiquettes (`[PERSONNE_1]`…) avant d'envoyer un texte à une IA, garde la table de correspondance **en local**, puis remet les vrais noms dans la réponse.

## Démarrage
```sh
git clone https://github.com/Annayia-04/Jean-Michel-Co.git
cd Jean-Michel-Co
sh scripts/install-hooks.sh   # garde-fous locaux (une fois)
```
Les vrais documents restent **hors de ce dossier**. Travailler sur `data/fictif/`.

## Pour les IA et les humains
- Règles communes : [`AGENTS.md`](AGENTS.md) (importé par `CLAUDE.md`)
- Sécurité et données : [`docs/SECURITE.md`](docs/SECURITE.md)
- Collaboration : [`docs/WORKFLOW.md`](docs/WORKFLOW.md) · tâches : [`docs/TACHES.md`](docs/TACHES.md)
