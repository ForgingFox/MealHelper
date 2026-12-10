#!/bin/sh
# Reine Rechenlogik testen (Node 18+). Die App-Dateien werden als ES-Module kopiert.
set -e
cd "$(dirname "$0")"; T=$(mktemp -d)
cp ../logic.js "$T/logic.mjs"; sed "s#'./logic.js'#'./logic.mjs'#" ../charts.js > "$T/charts.mjs"
sed "s#'./logic.js'#'./logic.mjs'#" ../report.js > "$T/report.mjs"
cp ../pdfdoc.js "$T/pdfdoc.mjs"
for f in logic_test.mjs charts_test.mjs game_test.mjs report_test.mjs pdf_test.mjs; do cp "$f" "$T/"; (cd "$T" && node "$f"); done
rm -rf "$T"
