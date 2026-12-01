#!/bin/sh
# Lanceur du contrôle des chemins interdits (logique : check_no_real_data.py).
# Usage : sans argument = fichiers indexés (hook) ; --all = tous les fichiers suivis (CI).
# Codes : 0 = OK, 1 = fichier interdit, 2 = erreur technique (jamais 0 en cas d'erreur).
dir=$(dirname "$0")
for py in python3 python; do
  if command -v "$py" >/dev/null 2>&1 &&
     "$py" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then
    exec "$py" "$dir/check_no_real_data.py" "$@"
  fi
done
echo "⚠️  Python 3.8+ introuvable (python3 ou python) : contrôle NON effectué." >&2
exit 2
