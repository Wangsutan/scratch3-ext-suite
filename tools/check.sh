#!/usr/bin/env bash
# One-shot check: syntax + catalog self-check + tests. Zero dependencies (Node built-ins only).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== node --check =="
find install tools test -name '*.js' -print0 | xargs -0 -n1 node --check
node --check install/install.js
node --check tools/probe.mjs

echo "== catalog self-check =="
node -e "const c=require('./install/catalog').loadCatalog(process.cwd()); for (const e of c) console.log(e.id, e.preload, e.files.length+' files')"

echo "== English lint (comments / in-code text) =="
node tools/lint-english.mjs

echo "== node --test =="
node --test test/*.test.js

echo
echo "all checks passed"
