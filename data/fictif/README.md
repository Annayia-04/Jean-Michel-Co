# Données fictives

Seul endroit où les IA ont le droit de lire des documents d'exemple.
Tout ici doit être **inventé** (noms, entreprises, montants, voix). Aucun vrai CV, contrat ou nom de client, même « légèrement modifié ».

## Ce qui est autorisé ici (et nulle part ailleurs)
Documents (`.pdf`, `.docx`, `.xlsx`…), enregistrements audio (`.wav`, `.mp3`, `.m4a`…), journaux `.log` et dossiers `exports/` / `extractions/` : ils sont refusés partout ailleurs, mais acceptés sous `data/fictif/` pour tester la chaîne de bout en bout. Privilégier quand même `.md`/`.txt`, plus faciles à relire.

## Ce qui reste interdit, même ici
Dossiers `mapping/`, `runtime/`, `secrets/`, `donnees-reelles/`…, tables de correspondance (`*mapping*.json`, `*.mapping.*`, `*correspondance*`), bases `.sqlite`/`.db`, `.env` (sauf `.env.example`), clés et certificats. Les tests génèrent leurs tables de correspondance à l'exécution.

La liste complète est dans `scripts/check_no_real_data.py` et `.gitignore`, résumée dans `docs/SECURITE.md`.
