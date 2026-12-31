#!/usr/bin/env bash
# A safety wrapper only: calling it still requires explicit authorization to deploy.
set -euo pipefail
abort(){ printf '部署已中止：%s\n' "$1" >&2; exit 2; }
[[ "$#" -eq 2 && "${2:-}" == "bhcs-leave" ]] ||
  abort '必須明確指定 bhcs-leave。用法：bash leave-backend/deploy.sh {rules|hosting|functions} bhcs-leave'
case "$1" in
  rules) only='firestore:rules,firestore:indexes';;
  hosting) only='hosting';;
  functions) only='functions:journal-auth';;
  *) abort '只接受 rules、hosting 或 functions（各自獨立發布）。';;
esac
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
# No change to project configuration: absent .firebaserc is valid. Any existing
# alias/site-target mapping must not redirect the explicit project. Fail closed
# if the repository's expected deployment sources or codebase have changed.
if ! node -e '
const fs=require("node:fs");
const eq=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join()===keys.sort().join();
try{
  if(fs.existsSync(".firebaserc")||fs.existsSync(".firebaserc/")||fs.readdirSync(".").includes(".firebaserc")){
    if(!fs.lstatSync(".firebaserc").isFile())throw Error("unexpected alias file");
    const rc=JSON.parse(fs.readFileSync(".firebaserc","utf8"));
    if(!eq(rc,["projects"])||!eq(rc.projects,["default"])||rc.projects.default!=="bhcs-leave")throw Error("unsafe project aliases");
  }
  if(!fs.lstatSync("firebase.json").isFile())throw Error("unexpected configuration file");
  const c=JSON.parse(fs.readFileSync("firebase.json","utf8"));
  if(!eq(c.firestore,["rules","indexes"])||c.firestore.rules!=="leave-backend/firestore.rules"||c.firestore.indexes!=="leave-backend/firestore.indexes.json")throw Error("unexpected Firestore configuration");
  if(!c.hosting||Array.isArray(c.hosting)||c.hosting.public!=="leave-public"||"target" in c.hosting||"site" in c.hosting)throw Error("unexpected Hosting configuration");
  if(!Array.isArray(c.functions)||c.functions.length!==1||c.functions[0].source!=="leave-functions"||c.functions[0].codebase!=="journal-auth")throw Error("unexpected Functions configuration");
}catch(e){console.error(e.message);process.exit(1);}
'; then abort '專案別名或 firebase.json 設定與受保護入口不符；請手動核對，不發布。';fi
printf '部署目標：bhcs-leave｜範圍：%s\n' "$1"
exec firebase deploy --project bhcs-leave --config firebase.json --only "$only"
