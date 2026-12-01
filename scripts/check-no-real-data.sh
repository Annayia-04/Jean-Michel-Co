#!/bin/sh
# Refuse les fichiers sensibles. Usage : sans argument = fichiers indexés (hook) ; avec --all = tout le dépôt suivi (CI).
if [ "$1" = "--all" ]; then files=$(git ls-files); else files=$(git diff --cached --name-only --diff-filter=ACMR); fi
bad=$(printf '%s\n' "$files" | grep -Ei '(^|/)(donnees-reelles|mapping|secrets|Mon-Kit[^/]*|CV-candidats_source-client|Contrats_source-client)/|\.mapping\.|correspondance|(^|/)\.env($|\.)|\.(pem|key|pdf|docx|xlsx)$' | grep -v '(^|/)\.env\.example$' | grep -v '^\.env\.example$')
if [ -n "$bad" ]; then
  echo "❌ Fichiers interdits (données réelles / secrets) :" >&2
  echo "$bad" >&2
  echo "Retire-les de l'index : git rm --cached <fichier>" >&2
  exit 1
fi
exit 0
