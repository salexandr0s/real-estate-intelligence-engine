#!/bin/sh
# Run from the workspace root after pruning development dependencies.
set -eu

mkdir -p /runtime
cp -R package.json package-lock.json node_modules /runtime/

# npm links each workspace into node_modules. Keep the link targets and
# dependencies that npm installed inside the workspace instead of hoisting.
for manifest in apps/*/package.json packages/*/package.json; do
  dir=${manifest%/*}
  mkdir -p "/runtime/$dir"
  cp -R "$manifest" "$dir/dist" "/runtime/$dir/"
  # TypeScript also emits tests, whose runner is a development dependency.
  find "/runtime/$dir/dist" -type f \( -name '*.test.*' -o -name '*.spec.*' \) -delete
  if [ -d "$dir/node_modules" ]; then
    cp -R "$dir/node_modules" "/runtime/$dir/"
  fi
done

cp -R packages/db/migrations packages/db/data /runtime/packages/db/
node scripts/runtime/check-bundle-imports.mjs /runtime
