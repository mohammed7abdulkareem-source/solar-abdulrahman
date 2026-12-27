#!/bin/sh
# Temporary local packages only. Application dependencies and root lockfile stay untouched.
set -eu
QA=$(mktemp -d)
npm install --ignore-scripts --no-save --no-audit --no-fund --prefix "$QA" @electric-sql/pglite@0.2.17
export SOLAR_QA_DEPS="$QA"
export AWS_EXECUTION_ENV=AWS_Lambda_nodejs22.x
node tests/memory-verify.mjs
