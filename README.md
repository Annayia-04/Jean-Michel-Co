# Hackathon Signarama : utiliser l'IA sans exposer les données sensibles

Outil local qui retire les données identifiantes (personnes, entreprises) des documents de Signarama Montpellier avant de les confier à une IA, puis remet les vrais noms dans la réponse. Brief complet : `A-LIRE_Brief-equipe-hackathon_Signarama.md`.

Base de code : **Tamis**, un ATS existant (TanStack Start, React, Drizzle, PGlite), adapté au recrutement de Signarama.

## Ce qui marche aujourd'hui
- Campagnes de recrutement « Assistant(e) commercial(e) et administratif(ve) » et « Technicien(ne) poseur d'enseignes ».
- Dépôt de CV (PDF, .docx, .doc, .odt), anonymisation par règles en local, **relecture humaine obligatoire** avant tout envoi.
- Analyse par l'IA du CV anonymisé : critères, score par axe, points forts, questions d'entretien.

## Prochaines étapes
Étiquettes numérotées (`[PERSONNE_1]`, `[ENTREPRISE_2]`) avec table de correspondance locale et restauration, règles entreprise (SIRET, RCS, IBAN), OCR des scans, contrats et devis, modèle de contrat à dupliquer. Détail dans `CLAUDE.md`.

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
