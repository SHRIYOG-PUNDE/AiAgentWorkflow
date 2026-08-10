#!/usr/bin/env bash
# Creates the 4 demo Auth users via the (already proven working in your
# environment) signup API, then points org_members at their REAL user_id
# instead of the seed file's placeholder fixed UUIDs. This sidesteps the
# `locale` NOT NULL problem entirely — no raw auth.users INSERT involved.
#
# Safe to re-run: for each org+role it deletes any existing org_members row
# and re-inserts a fresh one, so it fixes up whatever inconsistent state is
# currently there (including the placeholder-UUID rows from the earlier
# partially-failed seed run) without you needing to know exactly what state
# that is first.
#
# Usage: ./create_demo_users.sh
# Override any of these via env vars if your setup differs:
set -euo pipefail

AUTH_URL="${AUTH_URL:-https://local.auth.local.nhost.run/v1}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-ai-agent-workflow-builder-postgres-1}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-local}"
DEMO_PASSWORD="${DEMO_PASSWORD:-Password123!}"
RESET_DEMO_USERS="${RESET_DEMO_USERS:-false}"

# email|org name|role  (org name must match nhost/seeds/default/001_demo.sql exactly)
DEMO_USERS=(
  "owner@orga.test|Org A — Acme Agents|owner"
  "editor@orga.test|Org A — Acme Agents|editor"
  "viewer@orga.test|Org A — Acme Agents|viewer"
  "owner@orgb.test|Org B — Bolt Systems|owner"
)

psql_exec() {
  docker exec -i "$POSTGRES_CONTAINER" psql -U "$PGUSER" -d "$PGDATABASE" -t -A -c "$1"
}

echo "Checking Postgres container is reachable..."
if ! psql_exec "select 1;" > /dev/null 2>&1; then
  echo "ERROR: could not reach Postgres via 'docker exec $POSTGRES_CONTAINER'."
  echo "Run 'docker ps' and set POSTGRES_CONTAINER to the actual container name, e.g.:"
  echo "  POSTGRES_CONTAINER=my-actual-name ./create_demo_users.sh"
  exit 1
fi

# The original seed may have inserted placeholder auth.users rows with no
# password credential. Signup correctly refuses to overwrite them. This
# opt-in reset deletes only the four named demo accounts and their membership
# links, then lets Auth create proper password hashes below.
if [ "$RESET_DEMO_USERS" = "true" ]; then
  echo "Resetting only the four demo Auth accounts..."
  psql_exec "
    delete from org_members
    where user_id in (
      select id from auth.users
      where email in ('owner@orga.test', 'editor@orga.test', 'viewer@orga.test', 'owner@orgb.test')
    );
    delete from auth.users
    where email in ('owner@orga.test', 'editor@orga.test', 'viewer@orga.test', 'owner@orgb.test');
  " > /dev/null
fi

for entry in "${DEMO_USERS[@]}"; do
  IFS='|' read -r email org role <<< "$entry"
  echo ""
  echo "== $email  ($org / $role) =="

  resp=$(curl -sk -X POST "$AUTH_URL/signup/email-password" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$email\",\"password\":\"$DEMO_PASSWORD\"}")

  user_id=$(echo "$resp" | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
    print(d.get('session', {}).get('user', {}).get('id', '') or '')
except Exception:
    print('')
" 2>/dev/null || true)

  if [ -z "$user_id" ]; then
    echo "  signup returned no new session (likely already exists: $(echo "$resp" | head -c 120)) — looking up by email"
    user_id=$(psql_exec "select id from auth.users where email = '$email';" | tr -d '[:space:]')
  fi

  if [ -z "$user_id" ]; then
    echo "  FAILED: could not create or find $email."
    echo "  Full signup response: $resp"
    continue
  fi
  echo "  user_id: $user_id"

  org_id=$(psql_exec "select id from organizations where name = '$org';" | tr -d '[:space:]')
  if [ -z "$org_id" ]; then
    echo "  FAILED: organization '$org' not found in the database — check the seed actually applied."
    continue
  fi

  psql_exec "delete from org_members where org_id = '$org_id' and role = '$role';" > /dev/null
  psql_exec "insert into org_members (org_id, user_id, role) values ('$org_id', '$user_id', '$role');" > /dev/null
  echo "  linked as '$role' in '$org'"

  signin_resp=$(curl -sk -X POST "$AUTH_URL/signin/email-password" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$email\",\"password\":\"$DEMO_PASSWORD\"}")

  if echo "$signin_resp" | grep -q accessToken; then
    echo "  sign-in OK"
  else
    echo "  sign-in FAILED: $signin_resp"
  fi
done

echo ""
echo "Done. Verify the full membership table with:"
echo "  docker exec -i $POSTGRES_CONTAINER psql -U $PGUSER -d $PGDATABASE -c \\"
echo "    \"select o.name as org, om.role, u.email from org_members om join organizations o on o.id=om.org_id join auth.users u on u.id=om.user_id order by o.name, om.role;\""
