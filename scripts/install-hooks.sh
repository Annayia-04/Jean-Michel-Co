#!/bin/sh
# Active le hook pre-commit du dépôt (core.hooksPath=.githooks), une fois par clone.
# Usage : sh scripts/install-hooks.sh [--force]
#   --force : remplace un core.hooksPath déjà défini / ignore un hook existant (après l'avoir lu !).
set -eu

fail() { echo "❌ $*" >&2; exit 1; }

force=0
case "${1:-}" in
  "") ;;
  --force) force=1 ;;
  *) fail "Option inconnue : $1 (usage : sh scripts/install-hooks.sh [--force])" ;;
esac

top=$(git rev-parse --show-toplevel 2>/dev/null) ||
  fail "Pas dans un dépôt git : lance ce script depuis le clone du projet."
cd "$top"

for f in .githooks/pre-commit scripts/check-no-real-data.sh scripts/check_no_real_data.py; do
  [ -f "$f" ] || fail "Fichier manquant : $f. Es-tu sur une branche qui contient le harnais ? (voir README)"
done

# 1. Un core.hooksPath existe déjà (dépôt, global ou système) ?
current=$(git config --get core.hooksPath || true)
if [ -n "$current" ] && [ "$current" != ".githooks" ]; then
  origin=$(git config --show-origin --get core.hooksPath | cut -f1)
  if [ "$force" -ne 1 ]; then
    fail "core.hooksPath vaut déjà « $current » ($origin). Je ne l'écrase pas : tes hooks actuels ne tourneraient plus. Relance avec --force si c'est voulu."
  fi
  echo "⚠️  core.hooksPath « $current » ($origin) remplacé par .githooks pour ce dépôt (--force)." >&2
fi

# 2. Un hook pre-commit local existe déjà dans .git/hooks ? Il serait ignoré.
legacy="$(git rev-parse --git-path hooks)/pre-commit"
if [ "$current" != ".githooks" ] && [ -f "$legacy" ]; then
  if [ "$force" -ne 1 ]; then
    fail "Un hook existe déjà : $legacy. Il ne serait plus exécuté. Intègre-le à .githooks/ ou relance avec --force."
  fi
  echo "⚠️  $legacy ne sera plus exécuté (--force)." >&2
fi

git config core.hooksPath .githooks
chmod +x .githooks/pre-commit scripts/check-no-real-data.sh scripts/check_no_real_data.py

# 3. Vérifications avant d'annoncer le succès.
[ "$(git config --get core.hooksPath)" = ".githooks" ] || fail "core.hooksPath n'a pas pu être défini."
[ -x .githooks/pre-commit ] || fail ".githooks/pre-commit n'est pas exécutable."
status=0
sh .githooks/pre-commit >/dev/null 2>&1 || status=$?
case "$status" in
  0) ;;
  1) echo "⚠️  Le hook fonctionne, mais des fichiers actuellement indexés sont refusés : lance « sh scripts/check-no-real-data.sh » pour les voir." >&2 ;;
  *) fail "Le hook ne fonctionne pas (code $status). Python 3.8+ est-il installé ? Lance « sh scripts/check-no-real-data.sh » pour le détail." ;;
esac

echo "✅ Hook pre-commit actif (core.hooksPath=.githooks) et contrôle opérationnel."
