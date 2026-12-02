# Sécurité et données

## Principe
Un **assistant de développement hébergé** (Claude Code, Codex, Cursor…) envoie à son fournisseur tout ce qu'il lit : fichiers, sorties de commandes. Il ne doit donc **jamais avoir accès aux vraies données**. L'application, elle, traite les vraies données **en local** et n'envoie à l'IA externe que du texte pseudonymisé et validé.

## Trois périmètres
| Périmètre | Données réelles ? | Ce qui sort de la machine |
|---|---|---|
| Assistants de développement | **Non** : `corpus-fictif/` et `data/fictif/` uniquement | Ce que l'assistant lit (donc rien de réel) |
| Application locale (pseudonymisation + modèle local Ollama/Mistral) | **Oui**, sur le poste de Signarama | Rien, sauf la charge validée ci-dessous |
| IA externe (Claude) | **Non** | Texte pseudonymisé **et validé par une personne** |

Invariants de l'application : pas de repli brut vers Claude si le moteur local échoue ; chat, vocal, prompt, pièces jointes et noms de fichiers passent par le même contrôle ; toute modification après validation invalide l'approbation.

## Zones du dépôt
| Zone | Contenu | Assistant de dev peut lire ? | Git |
|---|---|---|---|
| `data/fictif/` | exemples **inventés** (y compris `.pdf`, audio, exports) | Oui | Oui |
| `corpus-fictif/` | corpus **inventé** généré par `npm run corpus` ; chaque document doit figurer dans `corpus-fictif/verite-terrain.json` (preuve de provenance contrôlée par le contrôleur) | Oui | Oui |
| `donnees-reelles/`, `Mon-Kit*/`, `CV-candidats_source-client/`, `Contrats_source-client/` | documents du client | **Non** | **Non** |
| `mapping/`, `*mapping*.json`, `*.mapping.*`, `*correspondance*` | table vrai nom ↔ étiquette | **Non** | **Non** |
| `runtime/`, `.data/`, `valides/`, `*.sqlite`, `*.db`, `*.table.json` | état de l'application (base PGlite, sessions, tables, versions validées, journaux) | **Non** | **Non** |
| `.env`, `.env.*`, `secrets/`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`… | clés | **Non** | **Non** (sauf `.env.example` aux valeurs vides) |
| Documents, audio, `*.log`, `exports/`, `extractions/` hors `data/fictif/` | souvent des données réelles | **Non** | **Non** |
| Texte étiqueté **relu par une personne** | sortie de la pseudonymisation | Oui | Non (par défaut) |

**Exceptions nominatives** (liste unique : `NAMED_EXCEPTIONS` dans `scripts/check_no_real_data.py`, miroir dans `.gitignore`) : `src/server/correspondance.ts` et `drizzle/0011_table_correspondance.sql` (code et schéma, pas des données) ; `A-LIRE_Brief-equipe-hackathon_Signarama.docx` (brief non confidentiel, à confirmer par la propriétaire). Elles ne lèvent que les règles de **nom** : le contenu texte reste analysé, et aucun voisin (`correspondance.json`, `correspondance.ts.bak`, un dossier `correspondance/`) n'est autorisé.

`.env.example` : autorisé à toute profondeur (ex. `config/.env.example`) car c'est un modèle ; ses valeurs de clés/mots de passe doivent être vides. Tout autre `.env*` est refusé.

## Défense en profondeur (et ses limites)
1. Règles écrites : `AGENTS.md` / `CLAUDE.md`.
2. Claude Code : `permissions.deny` dans `.claude/settings.json`. **Ce n'est pas une isolation système** (commandes indirectes, autres outils, sous-processus). Autres outils (Codex, Cursor…) : pas d'équivalent versionné fiable. Donc : **garder les vrais documents hors de la machine ou du compte de développement**, et ne jamais ouvrir un assistant dans un dossier de vraies données.
3. `.gitignore` + hook `pre-commit` (`sh scripts/install-hooks.sh`) : refusent les **chemins** interdits et quelques motifs de secrets évidents (clés privées, clés API). Ils ne voient **ni le contenu métier** (un vrai nom dans un `.md` passe), **ni l'historique git**, ni ce qui est hors du dépôt.
4. CI `Garde-fous` sur chaque PR vers `dev` ou `main` : même contrôle sur tout le dépôt + tests du harnais.
5. Protection de `dev` et `main` côté GitHub : **pas encore active** (proposition : `docs/ops/ADMIN_GITHUB.md`).
6. Claude Code seulement : les `deny` couvrent aussi le dossier des données de l'application sous Windows (`~/AppData/Local/...`), chemins **non vérifiés** sur un poste réel ; Hermes, Codex et les autres outils ne sont pas configurés par ce fichier (`docs/ops/OUTILS_IA.md`).

## Si une donnée réelle a été committée
1. Prévenir l'équipe immédiatement. 2. Ne pas juste la supprimer dans un nouveau commit : l'historique la garde. 3. Réécrire l'historique / supprimer la branche (admin) et, si le dépôt a été poussé, considérer la donnée comme exposée.

## Fin du hackathon (3 décembre)
Concerne les **copies de travail** faites pour le hackathon, pas les originaux détenus par Signarama.
- [ ] Supprimer les copies des vrais documents sur les postes de l'équipe et dans le Drive de travail du hackathon
- [ ] Supprimer les tables de correspondance et l'état de l'application (`runtime/`, `.data/`, `valides/`, dossier des données) produits pendant le hackathon
- [ ] Révoquer/tourner les clés API utilisées
- [ ] Vérifier `git log --all` : aucun fichier réel
- [ ] Confirmer à Charlène par écrit
