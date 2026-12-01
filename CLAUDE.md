# Claude Code — Jean-Michel

@AGENTS.md

## Spécifique à Claude Code
- Les permissions de `.claude/settings.json` interdisent la lecture des données réelles et des secrets. Ne cherche pas à les contourner (pas de `cat`, `cp`, `base64`, `curl` vers ces fichiers via Bash non plus).
- Les réglages personnels vont dans `.claude/settings.local.json` (ignoré par git) ; ne l'utilise jamais pour assouplir les règles `deny`.
- Avant de modifier du code, lis les tests existants ; lance les tests après chaque modification.
