#!/bin/sh
# Start a clean local copy of the portal (empty database) on port 8788 for the tests.
cd "$(dirname "$0")/.."
pkill -f "wrangler dev --port 8788" 2>/dev/null; sleep 1
rm -rf .wrangler/state
printf 'PORTAL_SECRET=local-test-secret-phrase\n' > .dev.vars
(WRANGLER_SEND_METRICS=false npx wrangler dev --port 8788 --local > /tmp/portal-wrangler.log 2>&1 &)
for i in $(seq 1 60); do
  if curl -s -m 2 -X POST -H 'x-jtm: 1' -H 'content-type: application/json' -d '{}' http://localhost:8788/api/open/state | grep -q '"setup":true'; then echo "portal ready"; exit 0; fi
  sleep 1
done
echo "portal did not start"; tail -30 /tmp/portal-wrangler.log; exit 1
