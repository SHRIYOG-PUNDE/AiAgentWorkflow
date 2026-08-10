#!/usr/bin/env bash
# The nhost CLI resolves {{NHOST_FUNCTIONS_URL}} in metadata automatically.
# Plain `hasura metadata apply` doesn't do that templating, so for the
# docker-compose fallback path this script substitutes it into a temp copy
# of the metadata directory before applying.
set -euo pipefail

FUNCTIONS_URL="${1:-http://functions:4000}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../nhost/metadata" && pwd)"
TMP_DIR="$(mktemp -d)"

cp -r "$SRC_DIR"/* "$TMP_DIR"/
grep -rl '{{NHOST_FUNCTIONS_URL}}' "$TMP_DIR" | xargs -r sed -i "s#{{NHOST_FUNCTIONS_URL}}#${FUNCTIONS_URL}#g"

echo "Applying metadata from $TMP_DIR (functions url: $FUNCTIONS_URL)"
(cd "$TMP_DIR" && hasura metadata apply --endpoint http://localhost:1337 --admin-secret "${HASURA_GRAPHQL_ADMIN_SECRET:-devsecret}")

rm -rf "$TMP_DIR"
