# Index de contexte : par où commencer

Point d'entrée de lecture pour tout agent ou intervenant. Court par conception : il renvoie, il ne recopie pas. Les références exactes (version, empreinte, statut) sont dans `docs/ops/REFERENCE_PROJET.md`.

## Ordre de lecture (toutes tâches)
1. `AGENTS.md` (règles, périmètres de données, branches, terminé).
2. Pack de référence du Drive, dans cet ordre de priorité : `03` décisions et arbitrages → `01` CDC fonctionnel et `02` CDC technique (v2.0, **à valider par la cliente**) → `04` points ouverts, `05` matrice, `06` état du code. Les copies ne sont pas dans Git.
3. `docs/ops/ECARTS_ET_ARBITRAGES.md` : contradictions et écarts connus, laissés visibles.
4. `docs/TACHES.md` : lots, propriétaires, exigences visées.

## Lecture minimale par type de tâche
| Type de tâche | À lire en plus | Fichiers du dépôt concernés (état du code) |
|---|---|---|
| Moteur de pseudonymisation | CDCF 7.2, 7.4 ; CDCT DT-01 à DT-05 ; matrice EF-10/11/13 | `src/lib/pseudonymize.ts`, `src/lib/anonymize.ts`, `src/server/correspondance.ts` |
| Interface, parcours | Maquette de référence (Drive) ; CDCF 7.3, 8 ; arbitrages C1–C5 | `src/routes/`, `src/components/` |
| Stockage et correspondance | CDCF 7.4 ; arbitrages A4, A5 ; écart mapping par dossier | `src/server/db/`, `drizzle/`, `src/server/correspondance.ts` |
| Confidentialité et sorties vers un fournisseur | CDCF 7.3, 7.5, 9.1 ; CDCT DT-04, DT-08 ; risques R1 à R4 ; `AGENTS.md` règle 2 | `src/server/sas.ts`, `src/functions/sas.ts`, `src/lib/sas.ts` |
| Voix | Arbitrage A6 ; matrice EF-45, ENF-06 | `src/hooks/use-voice-recorder.ts`, `src/server/instructions.ts` |
| Packaging et moteur local | Arbitrage A7 ; risque R5 ; CDCT §8, §10 | `src-tauri/`, `src/server/runtime-local.ts`, `scripts/preparer-*.mjs`, `.github/workflows/bureau.yml` |
| Harnais et gouvernance | `docs/SECURITE.md`, `docs/WORKFLOW.md`, `docs/ops/GOUVERNANCE.md`, `docs/ops/ADMIN_GITHUB.md` | `scripts/check*`, `tests/harness/`, `.github/`, `.claude/` |

## Statuts
FAIT DOCUMENTÉ · DÉCISION RAPPORTÉE · PROPOSITION · À CONFIRMER · NON VÉRIFIÉ · RÉALISÉ AVEC PREUVE. Le tableau d'arbitrage du 2 décembre prime sur les transcriptions ; les CDC v2.0 ne sont pas un contrat signé ; « Fait » dans l'état du code est une lecture statique, pas une validation d'exécution.

## Ce que ce dépôt ne contient pas
Pas de CDC, pas de maquette, pas de transcription, pas de document client : tout cela reste hors Git (Drive, poste de la cliente). Tout exemple est fictif (`corpus-fictif/`, `data/fictif/`).
