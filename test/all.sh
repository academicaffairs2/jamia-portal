#!/bin/sh
# Every check, each on a clean local copy. sh test/all.sh  (add "ui" to run the browser walks as well)
# A test that stops before its last line is reported as STOPPED, so a crash can never look like a pass.
cd "$(dirname "$0")/.."
many() { grep -h "MANY QUERIES" /tmp/portal-wrangler.log 2>/dev/null | sed 's/.*MANY QUERIES/MANY QUERIES/' | sort | uniq -c | sort -rn | head -5 | sed 's/^/  near the limit: /'; }
run() { out=$("$@" 2>&1); many; echo "$out" | grep -E "FAIL" | cut -c1-300; echo "$out" | grep -E "[0-9]+ passed, [0-9]+ failed" || { echo "STOPPED: $*"; echo "$out" | grep -E "Error|Exception" | head -3 | cut -c1-300; }; }
run node test/calc.mjs
run node test/calc_semesters.mjs
run python3 tools/check_views.py
for t in test/api*.mjs; do sh test/serve.sh > /dev/null || { echo "server did not start"; exit 1; }; run node "$t"; done
if [ "$1" = "ui" ]; then for t in test/ui_*.py; do case "$t" in *ui_lib.py) continue;; esac; sh test/serve.sh > /dev/null; run python3 "$t"; done; fi
