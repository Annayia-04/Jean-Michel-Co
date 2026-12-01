# Kit Signarama — Utiliser l'IA sans exposer les données sensibles

## Le client
Signarama, agence de Montpellier spécialisée dans la signalétique d'entreprise (enseignes, panneaux, habillage). Elle manipule au quotidien des documents qui citent des personnes et des entreprises clientes.

## Le problème
Charlène voudrait utiliser des IA génériques (ChatGPT, Claude…) sur ses documents du quotidien : **CV, contrats de travail, contrats clients, devis**. Elle ne le fait pas aujourd'hui, par peur de divulguer des données confidentielles : noms, coordonnées, informations sur ses clients. Résultat : elle se prive de l'IA sur une bonne partie de son travail.

Exemples de demandes qu'elle aimerait faire :
- « Résume ce contrat. »
- « Quels sont les points de vigilance pour Signarama sur ce contrat ? »
- « Compare ces 10 CV et classe les candidatures au regard de l'offre d'emploi. »

## Offres d'emploi de l'agence
Pour l'exemple « compare ces CV au regard de l'offre d'emploi », quatre offres réelles de Signarama sont fournies dans le dossier `fiches-de-postes-signarama/` (voir `00_INDEX.md`) : assistante commerciale et administrative, technicien de production et poseur d'enseigne, chargé(e) de production graphiste (agence de Charlène), technicien poseur (autre agence, pour comparaison). Les postes que l'agence recrute le plus souvent sont **assistante commerciale** et **poseur d'enseigne et signalétique**.

**Offre de référence pour comparer les CV** : l'annonce Assistant(e) commercial(e) et administratif(ve) transmise par la cliente (`Annonce_Assistant-commercial.htm`, dans ce dossier ; publiée sur Indeed le 9 mars 2026), reprise dans la fiche 01. C'est la version qui fait foi : les CV de candidats y répondent.

## La solution fonctionnelle attendue : étiquette + table locale + restauration
1. **Étiquette** — Avant l'envoi, l'outil remplace dans le document toute donnée qui permet de retrouver une **personne ou une entreprise** par une étiquette : « Jean Dupont » devient `[PERSONNE_1]`, « Société Martin » devient `[ENTREPRISE_2]`.
2. **Table locale** — La correspondance entre étiquettes et vraies identités (`[PERSONNE_1] = Jean Dupont`) est gardée **uniquement sur la machine de Charlène**, comme une clé API rangée en local. Elle ne part jamais.
3. **Restauration** — L'IA travaille sur le document étiqueté ; quand la réponse revient, l'outil remet les vrais noms à la place des étiquettes.

Points d'attention fonctionnels :
- **Relecture avant envoi** : Charlène doit pouvoir vérifier ce qui part. Une donnée oubliée suffit à rendre l'outil inutile.
- **Entreprises, pas seulement personnes** : nom, adresse, SIRET, marque d'un client.
- **Images et métadonnées** : un logo client en en-tête de devis, une signature scannée ou le nom de l'auteur dans les propriétés du fichier identifient aussi le client.
- **Même étiquette pour une même personne** d'un document à l'autre.
- **Formats** : Word, PDF, documents scannés. À vous de choisir le périmètre réaliste pour le MVP.

## Quatre pistes techniques à explorer
Ces outils open source appliquent ce principe. **Aucun n'a été testé par l'équipe Oreegami** : à vous de les évaluer, de les combiner ou de faire autrement.

| Outil | Ce qu'il fait | Lien |
|---|---|---|
| **CloakPipe** | Relais (proxy) entre votre outil et l'API de l'IA : pseudonymes cohérents, table de correspondance locale, restauration dans la réponse. | https://hn.svelte.dev/item/47279550 |
| **PasteGuard** | Relais auto-hébergé (Docker) qui masque les données avant OpenAI ou Anthropic et les restaure ; peut aussi envoyer les demandes sensibles vers une IA locale. | https://github.com/sgasser/pasteguard |
| **phantom-documents** | Repère les noms avec une petite IA locale (plus fiable que des règles fixes) ; accepte PDF, Word, Markdown, texte. | https://pypi.org/project/phantom-documents/ |
| **pseudonym-mcp** | Serveur MCP pour Claude Desktop : règles fixes pour les identifiants, IA locale (Ollama) pour les noms de personnes et d'organisations. | https://socket.dev/npm/package/pseudonym-mcp |

## Tester sur les vrais documents de Charlène
Charlène veut voir l'outil fonctionner sur **ses vrais documents**, qui sont dans ce kit (source client, données personnelles réelles) :
- `CV-candidats_source-client/` : **10 CV** reçus pour l'offre d'assistant(e) commercial(e) (`Annonce_Assistant-commercial.htm`). Test attendu : étiqueter les CV, les relire, envoyer **les versions étiquetées** à une IA avec « Compare ces 10 CV au regard de l'offre », puis restaurer les vrais noms dans la réponse.
- `Contrats_source-client/` : un **contrat de travail** (PDF texte de 14 pages ; le nom du salarié figure aussi dans les propriétés du fichier) et un **contrat d'assurance décennale** (PDF scanné de 10 pages : le texte est une image). La priorité de Charlène : pouvoir dupliquer un contrat de travail sans les données confidentielles du précédent.
- **Un devis client**, demandé à Charlène, pas encore reçu : il sera ajouté au kit dès réception.

Règles, en trois temps :
1. **Construire** l'outil sur des documents fictifs, y compris quand vous codez avec Claude Code ou Codex : un agent IA envoie à son fournisseur tout ce qu'il lit.
2. **Traiter** les vrais documents uniquement dans l'outil terminé, en local, sur vos machines.
3. **Envoyer** à l'IA seulement les versions étiquetées et relues. La table de correspondance reste hors de tout dossier lu par un agent IA.

Les vrais documents restent dans l'équipe et sont supprimés après le hackathon.

## Contact client
Charlène est sollicitée pour présenter son besoin le **mardi 1er décembre au matin** (visio, heure à confirmer) et pour répondre à vos questions par téléphone le mercredi 2 et le jeudi 3 décembre, en dehors de ses rendez-vous. Passez par l'équipe Oreegami pour la joindre.
