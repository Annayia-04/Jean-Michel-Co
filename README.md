# Hackathon Oreegami : utiliser l'IA sans exposer les données sensibles

Outil local qui retire les données identifiantes (personnes, entreprises) des documents de Signarama Montpellier avant de les confier à une IA, puis remet les vrais noms dans la réponse. Brief complet : `A-LIRE_Brief-equipe-hackathon_Signarama.md`.

Stack : TanStack Start, React, Drizzle, PGlite (base embarquée), tesseract.js (OCR local), à partir d'un logiciel de recrutement existant.

## Ce qui marche aujourd'hui
Après connexion, quatre espaces :
- **Sas IA** : dépôt d'un document (PDF, y compris scanné, Word, LibreOffice, photo), étiquetage local (`[PERSONNE_1]`, `[ENTREPRISE_2]`, `[SIRET_1]`…), relecture express chronométrée, demandes prêtes à l'emploi, copie pour Claude, puis restauration des vrais noms dans la réponse. La table de correspondance est chiffrée et rangée hors du projet.
- **RH** : campagnes de recrutement, réception et tri des CV anonymisés, préparation des entretiens.
- **Contrats** : avenant de passage en CDI, contrat pour un nouveau salarié (données à compléter puis export Word sans nom dans les propriétés du fichier), points de vigilance.
- **Devis** : analyse d'un devis ou d'un appel d'offres confidentiel.

Détail technique et feuille de route dans `CLAUDE.md`.

## Règles impératives
- **Aucun vrai document client dans ce dépôt ni dans un dossier lu par un agent IA** (Claude Code, Codex). Développer uniquement avec `corpus-fictif/`.
- La table de correspondance reste sur la machine de l'utilisatrice, hors du dépôt.

## Démarrer (Windows)
1. `npm.cmd install`
2. Créer `.env.local` à partir de `.env.example` : `BETTER_AUTH_SECRET` (longue chaîne aléatoire) et `BETTER_AUTH_URL=http://localhost:8080`.
3. `npm.cmd run dev`, puis ouvrir http://localhost:8080. Le premier compte créé est administrateur.
4. Saisir une clé OpenAI dans Paramètres › Intelligence artificielle, puis « Réinitialiser la démo » pour importer les 10 CV fictifs.

## Outils de test
- `npm.cmd run corpus` : régénère le corpus fictif (CV, contrats, devis) et sa vérité terrain.
- `npm.cmd run test:anonymisation` : mesure ce que l'anonymisation masque sur ce corpus, sans base ni IA.
