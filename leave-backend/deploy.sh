#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 2 || "${2:-}" != "bhcs-leave" ]]; then
  printf '部署已中止：目標專案 ID 必須明確指定為 bhcs-leave。\n用法：bash leave-backend/deploy.sh {rules|web|functions} bhcs-leave\n' >&2
  exit 2
fi

case "$1" in
  rules|web|functions) ;;
  *) printf '部署已中止：只接受 rules、web 或 functions。\n' >&2; exit 2 ;;
esac

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
# Reject aliases that could reinterpret even the explicit project flag.
if ! node -e '
const config = JSON.parse(require("node:fs").readFileSync(".firebaserc", "utf8"));
const projects = config.projects;
if (!projects || Object.keys(config).length !== 1 || Object.keys(projects).length !== 1 || projects.default !== "bhcs-leave") process.exit(1);
'; then
  printf '部署已中止：.firebaserc 必須只設定 default 為 bhcs-leave。\n' >&2
  exit 2
fi

printf '部署目標：bhcs-leave｜範圍：%s\n' "$1"
case "$1" in
  rules) exec firebase deploy --project bhcs-leave --config firebase.json --only firestore:rules,firestore:indexes ;;
  web) exec firebase deploy --project bhcs-leave --config firebase.json --only firestore:rules,firestore:indexes,hosting ;;
  functions) exec firebase deploy --project bhcs-leave --config firebase.json --only functions:journal-auth ;;
esac
