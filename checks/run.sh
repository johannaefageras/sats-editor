#!/bin/sh
# Runs every browser check against site/. Usage: checks/run.sh [chrome|others|all]
cd "$(dirname "$0")/.." || exit 1
export SATS_TMP="${SATS_TMP:-/tmp/sats-checks}"
mkdir -p "$SATS_TMP" && [ -d "$SATS_TMP/node_modules/bulma" ] || (cd "$SATS_TMP" && npm init -y >/dev/null && npm i --no-audit --no-fund \
  @fontsource-variable/familjen-grotesk@5.3.1 @fontsource-variable/fraunces@5.3.1 @fontsource-variable/roboto-flex@5.3.1 @fontsource-variable/newsreader@5.3.1 @fontsource-variable/instrument-sans@5.3.1 \
  bootstrap @picocss/pico bulma >/dev/null)
[ -f site/sats.js ] || ./build.sh
python3 -m http.server "${PORT:=8124}" --directory site >/dev/null 2>&1 & server=$!
trap 'kill $server' EXIT
export SATS_URL="http://localhost:$PORT/"
sleep 1
say() { printf '%-28s' "$1"; shift; "$@" 2>&1 | grep -E 'FEL|Error|[0-9]+ ok|avviker' | cut -c1-240; }
if [ "${1:-all}" != others ]; then
  for t in blocks touch in_a_box tables interface pictures english; do
    say "$t" python3 checks/$t.py
    say "$t, with motion" env MOTION=1 python3 checks/$t.py
  done
  say smoothness python3 checks/smoothness.py
  say frameworks python3 checks/frameworks.py
fi
if [ "${1:-all}" != chrome ]; then
  for b in firefox webkit; do for t in others_basics others_blocks; do say "$t, $b" python3 checks/$t.py $b; done; done
fi
