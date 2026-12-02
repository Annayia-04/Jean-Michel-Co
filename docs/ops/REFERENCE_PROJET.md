# Références normatives du projet (manifeste)

Les documents de conception **restent sur le Drive** (décision rapportée) ; le dépôt n'en contient ni copie ni second jeu de CDC. Ce manifeste identifie les versions **reçues** par l'empreinte SHA-256. **L'empreinte identifie un fichier, elle ne prouve aucune validation.** Le contrôle local ne vérifie que le format et la cohérence de ce manifeste, pas le contenu courant du Drive.

Source consultée pour cette version : pack `.md` du 2 décembre 2026 (dossier de projet « livrables-md »), **copie vue** ; le document primaire sur le Drive et le tableau d'arbitrage source n'ont **pas** été lus (seuls leurs résumés dans le fichier 03). Vue du pack : NON VÉRIFIÉ contre le Drive.

## Pack de référence v2.0 (2 décembre 2026)
| Fichier | Rôle | Statut | Validation équipe | Validation cliente | SHA-256 |
|---|---|---|---|---|---|
| `03_DECISIONS_ET_ARBITRAGES.md` | Orientations A1–D3 + décisions des transcriptions ; prime sur les transcriptions | DÉCISION RAPPORTÉE | Tableau d'arbitrage « complété par l'équipe » (rapporté) | Non applicable | `d494bb2703d72b0d5595790c70a17ad78e2de8074c9e03bcbf59d1cd6e6eea75` |
| `01_CDC_FONCTIONNEL_JEAN-MICHEL_v2.0.md` | CDC fonctionnel v2.0 | PROPOSITION | Non confirmée | **À obtenir** (le document le dit) | `9c0c659fcd1cc1c1692f515f393ade1b7f7b9e8596f5aef31a05feba3c2c6014` |
| `02_CDC_TECHNIQUE_JEAN-MICHEL_v2.0.md` | CDC technique v2.0 | PROPOSITION | Non confirmée | À obtenir | `5aa7780445c9670d6cc63f15b5bdc74bf9877df8496d2a33a213a567dc945e16` |
| `04_POINTS_OUVERTS_ET_RISQUES.md` | P1–P8 et R1–R12 | À CONFIRMER | Non | Non applicable | `1b79754552fd159468147c8ff8b894c09d57c66714bd31e5344c7f4b523721c3` |
| `05_MATRICE_TRACABILITE.md` | Exigence → arbitrage → CDCT → code → test | NON VÉRIFIÉ (état du code par lecture statique) | Non | Non applicable | `cb6f5858ec09994af0a6128883f6327aab5231d783857e3428d28131ddf4e0d2` |
| `06_ETAT_DU_CODE_DEV.md` | État de `dev` au commit `14241b3` | NON VÉRIFIÉ (lecture statique, sans exécution) | Non | Non applicable | `46039a1756972131189fbfb760000466a8f20c0577936373918acbecdf8bfcda` |
| `07_CONTEXTE_SYNTHESE.md` | Résumé d'une page | FAIT DOCUMENTÉ | Non | Non applicable | `5d0dc7607d1725c3a633952b49432a064be705c46b97623083c0c69316058303` |
| `08_INSTRUCTIONS_PROJET_IA.md` | Instructions pour un projet ChatGPT/Claude | FAIT DOCUMENTÉ | Non | Non applicable | `dba995109c9fc71c7ad60d4527c070baaab664e36a5dae14e185993216d5dfdb` |
| `00_LISEZ-MOI.md` | Guide du pack | FAIT DOCUMENTÉ | Non | Non applicable | `29f2fa8e75cd9bcd78823ebde0f2bd8fae9671f21e8b32baa5def189a1e18026` |

URI/lien stable : **non disponible** dans ce dépôt (À CONFIRMER : lien Drive à ajouter par le référent fonctionnel).

## Commit applicatif de rattachement
| Élément | Valeur |
|---|---|
| Analyse (`06`) et matrice (`05`) | `dev` au commit `14241b3` (2 décembre, 15 h 28) |
| Harnais préparé sur | `dev` au commit `57c50f9e4606a4754ec1f157acaa7a5e5d041ccd97752ae862f38b0730b91a8b` |
| Dérive | `dev` a avancé après `14241b3` (notamment « Retours de la revue » : accueil, carte Gmail retirée d'Anonymiser, modèle local par défaut, versions figées ; « Moteur local : version figée et empreinte vérifiée »). L'état du code du pack est donc **partiellement périmé** : à relire avant toute recette. |

## Remplacé par ce pack (historique, ne pas utiliser)
CDC fonctionnel v1.0 et v1.1 ; CDC technique v1.1, matrice v1.1, points ouverts v1.1 ; pack de contexte 2.0 et 2.1 ; maquette `jean-michel.html` du 1er décembre. Les documents du 1er décembre sont historiques lorsqu'ils contredisent un arbitrage ultérieur explicite ; une proposition par défaut restée ouverte n'est **pas** une décision.

## Maquette de référence
`jean-michel.html` du dossier Drive « Maquette-Dossier UX_UI » (2 décembre) : fait référence pour l'interface (arbitrage C1). Non versionnée ici.

## Documents cités mais introuvables
Présentation PDF « Jean Michel and Co » et compte rendu des « Échanges » (P7) : non vus.

## Mettre à jour ce manifeste
Après réception d'une nouvelle version : calculer `sha256sum`, remplacer la ligne, mettre à jour le commit de rattachement et `docs/ops/CONTEXT_INDEX.md`, en PR `chore:` relue. Le test `tests/harness/test_ops_docs.py` contrôle le format (64 hexadécimaux, fichiers listés dans l'index).
