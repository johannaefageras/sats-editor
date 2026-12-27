#!/bin/sh
# Builds dist/ (sats.js for bundlers, sats.min.js for a script tag) and a small demo site in site/.
set -e
npx vite build --logLevel warn
npx terser dist/sats.js --module --compress passes=3,ecma=2020 --mangle -o dist/sats.min.js
mkdir -p site && cp demo/index.html site/ && cp dist/sats.min.js site/sats.js
