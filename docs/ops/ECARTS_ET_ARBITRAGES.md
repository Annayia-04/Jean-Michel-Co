# Écarts et arbitrages du lot harnais

Trace des écarts relevés et des décisions à prendre pendant ce lot. **Ce fichier ne modifie ni les CDC maîtres ni le code** : les écarts applicatifs sont conservés ici et dans le suivi des tâches, pas corrigés. Les invariants de confidentialité (`AGENTS.md`) s'appliquent pendant les arbitrages : une proposition par défaut ne devient jamais une permission de sortie de données.

Dernière lecture : 2 décembre 2026, `dev` au commit `57c50f9`. Statuts : voir `docs/ops/CONTEXT_INDEX.md`.

## A. Contradictions entre sources (à faire arbitrer)
| # | Sujet | Écart visible | Traitement dans ce lot | Statut |
|---|---|---|---|---|
| E1 | PGlite / Supabase | CDCT : PGlite ; P3 encore ouvert ; anciennes instructions Supabase ; jour 1 : « SQL sur Supabase » | Code préservé, aucune migration. Observé : PGlite (+ `DATABASE_URL` en option). Proposé : PGlite. Décidé : non | À CONFIRMER (P3) |
| E2 | Mapping par dossier | EF-13 et CA-2 au POC ; lot L6 reporté au MVP ; code : table globale | **Écart bloquant de conformité** ou changement de périmètre à valider ; l'exigence n'est pas modifiée ici | À CONFIRMER |
| E3 | Audio distant | A6 autorise Web Speech ou OpenAI ; l'audio confidentiel brut ne doit pas sortir | Distinguer dictée locale et option distante sur contenu non confidentiel ; aucune ouverture implicite aux audios réels ; aucun repli distant automatique | À CONFIRMER |
| E4 | Textes « zéro octet » | Promesse générale vs envoi à Claude (P1, R1) ; commit `7f7220f` retire la ligne « 00 octet » de l'accueil | La destination affichée n'autorise pas une promesse générale fausse ; le texte de la maquette conservé (C3) reste à adapter | À CONFIRMER (P1) |
| E5 | Export restauré | ENF-03 interdit les données personnelles dans les exports ; le métier prévoit un export local restauré | Séparer export métier local voulu et traces techniques ; clarifier la rédaction d'ENF-03 | À CONFIRMER |
| E6 | État du code | « Fait/Fonctionne » par lecture statique ; `dev` a avancé depuis `14241b3` | Distinguer présent dans le code, exécuté avec preuve, non vérifié | NON VÉRIFIÉ |
| E7 | Démo CV / RH | CV dans le cas de démo (UC-1) ; B9 : RH et Gmail masqués et désactivés | Définir routes et scénarios permis ; ne pas réactiver RH par supposition ; Gmail retiré d'Anonymiser (`7f7220f`) mais relève et espace RH encore présents ; coupure côté serveur à faire (EF-120) | À CONFIRMER (P5) |
| E8 | Fournisseur d'IA | A2 : Mistral local ou Claude ; code : `askAi` appelle OpenAI ; Claude absent ; P2 | Pas de substitution implicite ; intégration Claude = lot L4 | À FAIRE (hors lot) |
| E9 | Nom du produit | C4 : « Jean-Michel » ; code/installeur : « Hackathon Oreegami », « Jean Michel » | Suivi (ENF-42 partiel) | À FAIRE (hors lot) |

## B. Écarts applicatifs gardés visibles (non corrigés dans ce lot)
EF-24/R4 éléments incertains non bloquants (L1) · EF-25/R2/R3 `sasAsk` accepte texte et demande du navigateur, demande libre non contrôlée (L2) · EF-27 aperçu sans demande ni destination (L3) · EF-43 pas d'intégration Claude (L4) · EF-01 TXT et MD refusés (L5) · EF-13 table globale (L6) · EF-30/34/R9 mode « démo en ligne » Vercel présent (L0) · R5 Ollama : le commit `57c50f9` fige la version et vérifie l'empreinte, **à vérifier** contre R5/EF-104 · installeur non signé · EF-120 · EF-08 pages non lues. Voir `docs/TACHES.md`.

## B bis. Résultats de tests fictifs observés pendant ce lot (2 décembre, `dev` @ `57c50f9`)
Scripts lus avant exécution : ils ne lisent que `corpus-fictif/` (via `fs`, `unpdf`, `fflate`, tesseract local), sans base, sans réseau ni appel de modèle.
- `test:types` : **19/19** documents bien classés (exécuté, passé).
- `test:pseudonymisation` (moteur générique, flux du Sas) : **120/120** masqués, 0 masqué à tort, 0 incohérence d'étiquette, 0 échec de restauration (exécuté, passé, sur fixtures seulement).
- `test:anonymisation` (ancien flux RH `anonymize.ts`) : **86/116** masqués ; fuites sur le contrat d'assurance scanné et sur le devis (entreprise, SIRET, TVA, noms). Le script sort avec le code 0 malgré ces fuites. **Écart applicatif non corrigé**, à ne pas confondre avec le moteur du Sas ; le flux RH est à désactiver (B9). Cela ne dit rien du POC complet : ces mesures ne couvrent ni l'envoi, ni la validation, ni l'interface.

## C. Écarts du harnais, traités ou consignés
| # | Sujet | Traitement |
|---|---|---|
| H-a | `corpus-fictif/` et `correspondance.ts` refusés par le contrôleur de `main` | Traités : provenance par `verite-terrain.json`, exceptions nominatives (`docs/SECURITE.md`) |
| H-b | PDF/DOCX fictifs non classifiés | Contenu **non ouvert** ; statut des 14 documents PDF et Word de `corpus-fictif/` à confirmer par une personne autorisée ; le brief `.docx` à la racine passe par une exception nominative, remplaçable par sa version `.md` |
| H-c | Workflow `bureau.yml` (Windows) : `actions/checkout@v4` ne récupère pas un dépôt SHA-256 | **Non modifié** (déclenché par `workflow_dispatch` ou tag `v*`, non testable ici sans lancer une livraison). **Lot CI distinct** à créer : reprendre la récupération Git de `garde-fous.yml` ; ne pas pousser de tag `v*` avant |
| H-d | Protections GitHub inactives, ruleset `Controles` désactivé | Proposition `docs/ops/ADMIN_GITHUB.md`, non appliquée |
| H-e | Historiques `main` et `dev` sans ancêtre commun | Note `docs/ops/RACCORDEMENT_HISTORIQUES.md`, non exécutée |
| H-f | Hermes : installation et chargement du contexte non vérifiés | `docs/ops/OUTILS_IA.md` : NON VÉRIFIÉ |
