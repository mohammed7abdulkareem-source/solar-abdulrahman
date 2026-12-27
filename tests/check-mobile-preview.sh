#!/bin/sh
# Temporary local packages only. Application dependencies and root lockfile stay untouched.
set -eu
QA=$(mktemp -d)
npm install --ignore-scripts --no-save --no-audit --no-fund --prefix "$QA" esbuild@0.25.10 playwright-core@1.50.1 @sparticuz/chromium@133.0.0
export SOLAR_QA_DEPS="$QA"
export AWS_EXECUTION_ENV=AWS_Lambda_nodejs22.x
node tests/mobile-v46-check.mjs
