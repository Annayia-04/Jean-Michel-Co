# Registre des tâches et contrat de tâche

Une ligne par lot, avec le contrat complet (`AGENTS.md`). Colonnes : `ID | objectif | exigences EF/ENF/CA ou règle du harnais | référence | commit de départ | opérateur et outil/modèle | branche | fichiers possédés | interfaces | hors périmètre | tests | arrêt | résultat et preuve | relecteur`. Les lots L0 à L11 viennent du CDC technique v2.0 (§12–13) ; **ils ne font pas partie du lot harnais**. Aucune ligne ci-dessous n'est « Fait » sans preuve.

## Lot en cours
| Champ | Contenu |
|---|---|
| ID | H-01 |
| Objectif | Harnais commun multi-IA sur la branche applicative, gouvernance, index de contexte, contrôles adaptés |
| Exigences | Règles du harnais (`AGENTS.md`) ; conformité aux CDC §10 « règles de développement imposées par le brief » (CDCF) |
| Référence | `docs/ops/REFERENCE_PROJET.md` |
| Commit de départ | `dev` @ `57c50f9e4606a4754ec1f157acaa7a5e5d041ccd97752ae862f38b0730b91a8b` |
| Opérateur / outil | À CONFIRMER (humain) ; Claude Code, voir `docs/ops/OUTILS_IA.md` |
| Branche | `chore/harnais-commun-multi-ia` |
| Fichiers possédés | `AGENTS.md`, `CLAUDE.md`, `README.md`, `.claude/`, `.github/`, `.githooks/`, `.gitignore`, `.gitattributes`, `scripts/check*`, `scripts/install-hooks.sh`, `tests/harness/`, `docs/ops/`, `docs/SECURITE.md`, `docs/WORKFLOW.md`, `docs/TACHES.md` |
| Hors périmètre | Tout code applicatif, `package.json`, `bureau.yml`, paramètres GitHub, configuration Hermes, raccordement des historiques |
| Tests | `python3 -m unittest discover tests/harness` ; `sh scripts/check-no-real-data.sh --all` |
| Arrêt | Donnée réelle croisée ; besoin de modifier le code applicatif ; consigne contradictoire |
| Résultat et preuve | Voir la description de la PR (résultats exacts, SHA) |
| Relecteur | À nommer (personne distincte de l'auteur) |

## Écarts produit gardés visibles (propriétaire : intégrateur, à nommer)
Chaque ligne est un **écart non corrigé** ; le statut « Code » vient de la lecture statique du pack (NON VÉRIFIÉ à l'exécution).

| Lot CDCT | Exigences / règles | Écart conservé | Risque | Code (lecture statique) | Test attendu |
|---|---|---|---|---|---|
| L0 | EF-30/34, EF-120, LO-02 | Mode « démo en ligne » Vercel encore présent ; RH et Gmail à couper **côté serveur** (EF-120), pas seulement masqués | R9 | Partiel | T8, T13 |
| L1 | EF-24, DT-08 | Éléments incertains et mots à vérifier non bloquants | R4 | Partiel | T5 |
| L2 | EF-25/27, DT-04 | Charge construite et validée côté serveur ; modification après validation, réutilisation d'approbation, document d'un autre dossier ; `sasAsk` reçoit texte et demande du navigateur | R2, R3 | Partiel | T2, T3 |
| L3 | EF-27, B3 | Aperçu avec demande et destination | R1 | Partiel | T3, T6 |
| L4 | EF-43, A2 | Intégration Claude ; fournisseur réellement retenu, pas de substitution implicite OpenAI/Claude | P2 | Partiel | T7, T8 |
| L5 | EF-01, B1 | TXT et MD refusés | | Partiel | T10 |
| L6 | EF-13, CA-2, A4 | Étiquette par dossier ; table globale actuellement (**écart POC/MVP ouvert**) | R8 | À faire | T9 |
| L7 | EF-104, R5 | Moteur local figé et empreinte vérifiée avant remise client (le commit `57c50f9` va dans ce sens : **à vérifier**) | R5 | Partiel | T14 |
| L8 | EF-45, ENF-06, A6 | Voix : aucun audio confidentiel brut envoyé en transcription distante par repli ; signalement quand l'audio part en ligne | | Partiel | |
| L9 | EF-47, EF-50b, B8 | Comparer deux documents ; gabarit vide | | À faire | |
| L10 | EF-80/83, B11 | Annulation | | À faire | CA-13 |
| L11 | R6 | Versions épinglées (début fait dans `7f7220f`) ; installeur signé ; nom « Jean-Michel » | R6 | Partiel | |
| — | Maquette | Texte de confidentialité cohérent avec les flux permis | R1 | À faire | |
| — | Recette | Tests sur contrat fictif, lot de CV fictifs, scan, appel d'offres/NDA fictif (P6 : fichier à fournir) | | À faire | |

Un lot applicatif ne modifie pas lui-même son exigence pour se déclarer conforme. Une CI verte du harnais ne valide pas ces lots.
