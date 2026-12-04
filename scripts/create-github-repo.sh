#!/usr/bin/env bash
set -euo pipefail

REPO_NAME="${REPO_NAME:-cryptonic-online}"
VISIBILITY="${VISIBILITY:-private}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

command -v gh >/dev/null || { echo "GitHub CLI (gh) is required"; exit 1; }
gh auth status

cd "${PROJECT_DIR}"
if [[ ! -d .git ]]; then
  git init -b main
fi
git add .
git status --short
read -r -p "Создать commit и отправить код в GitHub? [y/N] " answer
[[ "${answer}" =~ ^[Yy]$ ]] || exit 0
git commit -m "feat: launch Cryptonic trading terminal"
gh repo create "${REPO_NAME}" \
  --"${VISIBILITY}" \
  --source=. \
  --remote=origin \
  --push
