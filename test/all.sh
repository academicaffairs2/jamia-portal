#!/bin/sh
# Every check, each on a clean local copy. sh test/all.sh  (add "ui" to run the browser walks as well)
cd "$(dirname "$0")/.."
fail=0
node test/calc.mjs 2>&1 | grep -E "passed|FAIL" || fail=1
for t in test/api*.mjs; do sh test/serve.sh > /dev/null || { echo "server did not start"; exit 1; }; node "$t" 2>&1 | grep -E "passed|FAIL" || fail=1; done
if [ "$1" = "ui" ]; then for t in test/ui_*.py; do case "$t" in *ui_lib.py) continue;; esac; sh test/serve.sh > /dev/null; python3 "$t" 2>&1 | grep -E "passed|FAIL|Error|Exception" | cut -c1-300; done; fi
