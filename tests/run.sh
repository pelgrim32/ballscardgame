#!/usr/bin/env bash
# Runs every check: builds the server, starts it locally, then the engine, server and browser tests.
#   tests/run.sh            everything
#   tests/run.sh quick      skip the browser test (no Chrome needed)
set -u
cd "$(dirname "$0")/.."
node server/build.mjs || exit 1
PORT=${PORT:-8787}
node tests/devserver.mjs "$PORT" > /tmp/nuts-devserver.log 2>&1 &
DEV=$!
trap 'kill $DEV 2>/dev/null' EXIT
for i in $(seq 1 30); do curl -s "http://localhost:$PORT/api/health" >/dev/null && break; sleep 0.2; done
fails=0
echo "== rules (official test cases)"; node tests/rules.mjs > /tmp/nuts-rules.log; r=$?; tail -1 /tmp/nuts-rules.log; [ $r -eq 0 ] || fails=$((fails+1))
echo; echo "== bots (rules engine)";   node tests/sim.mjs 200 || fails=$((fails+1))
echo; echo "== fuzz (rules engine)";  node tests/fuzz.mjs 80 || fails=$((fails+1))
echo; echo "== game server";      node tests/server.mjs "http://localhost:$PORT" || fails=$((fails+1))
if [ "${1:-}" != "quick" ]; then
  echo; echo "== browser";        python3 tests/browser.py "" "http://localhost:$PORT" || fails=$((fails+1))
fi
echo; [ $fails -eq 0 ] && echo "ALL CHECKS PASSED" || echo "$fails TEST FILE(S) FAILED (server log: /tmp/nuts-devserver.log)"
exit $fails
