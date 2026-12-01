# Brief : connecteur Claude Desktop (MCP) pour le Sas Signarama

**Échéance : jeudi 3 décembre, 12 h (gel des fonctionnalités).** Présentation le soir même.
Si le connecteur n'est pas stable à midi, il est présenté en maquette dans la partie « vision cible » : aucun risque pour la démo principale.

## 1. Contexte en 30 secondes
Charlène (Signarama Montpellier) veut utiliser Claude sur ses contrats, devis et CV sans envoyer de noms de personnes ou d'entreprises. Notre outil, le **Sas**, remplace ces données par des étiquettes (`[PERSONNE_1]`, `[ENTREPRISE_2]`, `[SIRET_1]`…), lui fait **valider la liste avant tout envoi**, puis remet les vrais noms dans la réponse de l'IA. La correspondance étiquette / vraie valeur est gardée dans une **table locale chiffrée**, hors du projet.

Aujourd'hui, elle copie le texte étiqueté du Sas et le colle dans Claude. Elle utilise déjà Claude Desktop : ton connecteur lui évite ce copier-coller.

Brief complet du hackathon : `A-LIRE_Brief-equipe-hackathon_Signarama.md`. Contexte technique : `CLAUDE.md`.

## 2. Ce que tu construis
Un **serveur MCP local** (transport stdio), déclaré dans Claude Desktop, qui donne à Claude **uniquement des documents déjà étiquetés et validés par Charlène dans le Sas**.

### Deux règles de sécurité non négociables
1. **Pas d'étiquetage à la volée d'un fichier quelconque.** Un résultat d'outil MCP part directement chez le fournisseur de l'IA, sans que personne ne l'ait relu. Or le brief exige une relecture avant tout envoi. Le connecteur ne sert donc **que des documents validés** dans le Sas (section 3).
2. **Aucune restauration dans Claude.** Ne crée jamais d'outil qui renvoie les vraies valeurs (« restaurer », « qui est PERSONNE_1 ? »…). Elles se retrouveraient dans la conversation et repartiraient chez le fournisseur au message suivant. Pour restaurer, Charlène colle la réponse de Claude dans le Sas.

## 3. Contrat d'interface avec le Sas (dossier « validés »)
Quand Charlène valide un document dans le Sas, celui-ci écrit sa version étiquetée dans :

```
%LOCALAPPDATA%\Hackathon-Oreegami\valides\<id>.json
```

(à défaut de `LOCALAPPDATA` : `~/.local/share/Hackathon-Oreegami/valides/`, ou `OREEGAMI_DATA_DIR/valides/` si cette variable est définie). Le Sas est en cours de développement. **En attendant, crée toi-même des fichiers d'exemple à ce format**, à partir du corpus fictif.

```json
{
  "version": 1,
  "id": "2026-12-02-contrat-cdi-1",
  "titre": "Contrat de travail CDI (étiqueté)",
  "type": "contrat_travail",
  "texteEtiquete": "La société [ENTREPRISE_7], SIRET [SIRET_1], représentée par M. [PERSONNE_12]…",
  "etiquettes": ["ENTREPRISE_7", "SIRET_1", "PERSONNE_12"],
  "valideLe": "2026-12-02T10:15:00.000Z"
}
```

- `type` vaut `cv`, `contrat_travail`, `avenant`, `devis`, `appel_offres` ou `autre`.
- `etiquettes` liste les **noms** d'étiquettes présents, jamais leurs valeurs.
- Ces fichiers ne contiennent **aucune vraie donnée**. Ce n'est pas le cas de la table de correspondance, qui est chiffrée et que tu ne dois **jamais lire**.

Si tu as besoin d'un champ en plus, dis-le avant de le coder : le Sas doit l'écrire aussi.

## 4. Outils MCP à exposer
| Outil | Entrée | Sortie |
|---|---|---|
| `lister_documents_valides` | `type` (facultatif) | Pour chaque document : `id`, `titre`, `type`, `valideLe`. Les plus récents d'abord. |
| `lire_document_valide` | `id` | `texteEtiquete`, avec en tête une consigne : « Les crochets sont des étiquettes de pseudonymisation. Conserve-les telles quelles dans ta réponse et n'essaie jamais de deviner les valeurs. » |

C'est tout pour la version de jeudi. Si le temps le permet, un troisième outil :

| `lire_plusieurs_documents` | liste d'`id` (20 au plus) | Les textes étiquetés à la suite, séparés par un titre, pour comparer des CV ou des devis en une seule demande. |

Garde-fous à coder :
- `id` vérifié par une expression régulière (`^[\w.-]{1,120}$`), pour empêcher toute lecture hors du dossier `valides` (pas de `..`, pas de chemin absolu) ;
- fichier illisible ou `version` inconnue : message d'erreur clair, rien d'autre ;
- **contrôle de fuite** avant de renvoyer un texte : refuser s'il contient une adresse e-mail, un numéro de téléphone, un IBAN ou un SIRET en clair. Réutilise les expressions régulières de `src/lib/pseudonymize.ts`, et n'utilise pas la table.

## 5. Mise en œuvre conseillée
- **Stack** : TypeScript, comme le reste du projet. SDK officiel `@modelcontextprotocol/sdk`, transport `StdioServerTransport`, schémas d'entrée avec `zod` (déjà installé).
- **Emplacement** : `mcp/serveur.ts` à la racine du dépôt, et un script `"mcp": "tsx mcp/serveur.ts"` dans `package.json`. Tu ne touches à aucun fichier de `src/` : je travaille dessus en parallèle.
- **Lancement depuis Claude Desktop** (Windows) : dans `%APPDATA%\Claude\claude_desktop_config.json`, ajoute :

```json
{
  "mcpServers": {
    "sas-signarama": {
      "command": "npx.cmd",
      "args": ["tsx", "C:\\chemin\\vers\\Hackathon-Decembre\\mcp\\serveur.ts"]
    }
  }
}
```

  Redémarre Claude Desktop : les outils apparaissent dans la conversation.
- En stdio, **rien ne doit être écrit sur la sortie standard** à part le protocole MCP : les journaux vont sur `console.error`.

## 6. Règles du brief qui s'appliquent à toi
- **Ne travaille qu'avec des données fictives** (`corpus-fictif/`), y compris quand tu codes avec Claude Code ou Codex : un agent envoie à son fournisseur tout ce qu'il lit.
- **Ne lis jamais la table de correspondance** (`table-correspondance.enc`) et ne la copie nulle part.
- Ne place aucun vrai document client dans le dépôt.

## 7. Terminé quand
1. Dans Claude Desktop, « Liste mes documents validés » affiche les fichiers d'exemple.
2. « Résume le contrat <id> et donne les points de vigilance pour l'employeur » produit une réponse qui **garde les étiquettes** (`[PERSONNE_12]`…).
3. Cette réponse, collée dans le Sas, est restaurée correctement. C'est le test commun avec le Sas, à faire ensemble jeudi matin.
4. Un `id` comme `..\..\secret` est refusé, et un fichier d'exemple contenant un e-mail en clair est refusé par le contrôle de fuite.
5. Une courte section « Connecteur Claude Desktop » est ajoutée au `README.md` : installation et limites.

## 8. Pour la présentation
Une diapositive : le schéma « Sas (local, validation) → dossier validés → connecteur → Claude », et la phrase clé : **« Claude ne voit que ce que Charlène a validé, et ne revoit jamais les vrais noms. »**

## Contact
Questions sur le format du dossier `valides` ou sur le moteur : Délio (et la session Claude Code qui développe le Sas).
