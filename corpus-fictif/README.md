# Corpus fictif de test

Toutes les données de ce dossier sont **inventées**. C'est le seul jeu de documents à utiliser pendant le développement, y compris avec Claude Code ou Codex. Les vrais documents de Charlène ne doivent jamais être placés dans ce projet.

Régénérer : `npm run corpus` (script `scripts/corpus/generer.mjs`, données dans `scripts/corpus/donnees.mjs`). Ne pas modifier les fichiers générés à la main.

## Contenu

| Dossier | Fichiers | Ce qu'ils testent |
|---|---|---|
| `cv/` | 10 CV pour l'offre Assistant(e) commercial(e) et administratif(ve) : 7 PDF texte, 2 Word, 1 PDF scanné | noms composés, à apostrophe ou qui sont des mots courants (Petit, Marie), nom absent de l'en-tête, téléphone international, âge, nationalité, situation familiale, références (tierces personnes), métadonnées |
| `contrats/` | contrat de travail CDI en PDF (3 pages) et en Word, conditions particulières d'assurance décennale scannées (2 pages) | SIREN, SIRET, RCS, n° de sécurité sociale, IBAN, immatriculation, initiales en pied de page, signatures en image, nom de la salariée dans les propriétés du fichier, OCR |
| `devis/` | un devis client en PDF | logo du client en image, nom commercial du client dans une ligne du devis, SIRET et TVA intracommunautaire |

`verite-terrain.json` liste, pour chaque document, les données sensibles attendues avec leur catégorie et une politique :
- `masquer` : doit être remplacé par une étiquette ;
- `a_decider` : identifiant mais utile à l'analyse (ancien employeur d'un candidat, ville) ;
- `garder` (liste `aGarder`) : ne doit pas être masqué.

`entitesPartagees` liste les entités présentes dans plusieurs documents (l'employeur fictif SIGNALÉTIQUE DU LEZ et son président) : elles doivent recevoir la même étiquette partout.

Le CV attendu pour chaque niveau d'adéquation à l'offre (`forte`, `moyenne`, `faible`) est indiqué pour vérifier le classement de l'IA.

## Conventions des données fictives
- Téléphones dans les tranches réservées à la fiction par l'ARCEP (01 99 00, 04 65 71, 06 39 98).
- E-mails sur example.com, example.org, example.net.
- IBAN : l'exemple bancaire public FR76 3000 6000 0112 3456 7890 189.
- SIREN et SIRET calculés pour passer le contrôle de Luhn, n° de sécurité sociale avec une clé valide.
