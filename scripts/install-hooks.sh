#!/bin/sh
git config core.hooksPath .githooks
chmod +x .githooks/pre-commit scripts/check-no-real-data.sh
echo "✅ Hook pre-commit activé (core.hooksPath=.githooks)"
