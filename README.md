# AI Agent Workflow Builder

A mini n8n purpose-built for chaining AI agent steps: organizations, role-based
membership, workflows built from typed steps, four trigger types, two layers
of permissions, and live subscription-driven run progress including a
pause/approve gate.

Stack: **nhost (Postgres + Hasura + Auth + Functions) · Hasura GraphQL Engine
· PostgreSQL · GraphQL · Next.js**

```
repo/
  nhost/
    migrations/default/1700000000000_init/   -- schema (up.sql / down.sql)
    metadata/                                 -- Hasura relationships, permissions, actions
    seeds/default/001_demo.sql                -- Final Task demo data (2 orgs)
    nhost.toml                                -- nhost project config
  functions/                                  -- Action handlers, event triggers, scheduled trigger
    _lib/engine.js                            -- the actual workflow execution engine
    _lib/hasuraClient.js                      -- admin-secret GraphQL client
    actions/                                  -- triggerWorkflowRun, approveStep
    events/                                   -- notifyDispatch, watchedEventInsert
    scheduled/cronTrigger.js
    test/run.js                               -- end-to-end tests against a mock Hasura
  frontend/                                   -- Next.js app
  docker-compose.yml                          -- fallback local stack (no nhost CLI needed)
  docs/WRITEUP.md                             -- ~1 page design write-up
```

## Quickest path: nhost CLI (recommended)

1. Install the [nhost CLI](https://docs.nhost.io/reference/cli/installation) and Docker.
2. From the repo root, create your untracked local secrets file:
   ```bash
   cp .secrets.example .secrets
   # Replace the JWT placeholder in .secrets with: openssl rand -hex 32
   ```
   Keep the generated `.secrets` file private; it is intentionally ignored by Git.
3. Start the local backend:
   ```bash
   nhost up
   ```
   This reads `nhost/nhost.toml`, applies `nhost/migrations`, applies
   `nhost/metadata`, runs `nhost/seeds/default/001_demo.sql`, and starts
   Postgres, Hasura, Auth, Storage, and the `functions/` directory as
   serverless functions — all wired together automatically, including
   `{{NHOST_FUNCTIONS_URL}}` resolution in the Action/event trigger webhooks.
3. Hasura console: `http://localhost:1337` (admin secret from `nhost.toml` /
   `.secrets` — nhost prints it on `nhost up`).
4. Frontend:
   ```bash
   cd frontend
   cp .env.example .env.local   # defaults already point at localhost
   npm install --legacy-peer-deps
   npm run dev
   ```
   Open `http://localhost:3000`.

### Creating the demo users

The seed SQL creates the two organizations, the demo workflow, and its
steps/triggers — **but deliberately does not touch `auth.users`**. Nhost's
real Auth schema has more NOT NULL columns than a minimal insert can safely
satisfy (this bit us during testing: a raw `INSERT INTO auth.users (id,
email)` fails on a `locale` NOT NULL violation, and likely others behind
it), and guessing that column list is fragile across Auth versions.

Instead, run the provided script, which creates the 4 demo users through
Auth's own signup API (the officially supported, version-proof way) and
links them into `org_members` by org name + role:

```bash
chmod +x scripts/create_demo_users.sh
./scripts/create_demo_users.sh
```

It prints a sign-in check for each of the 4 users as it goes. Defaults to
password `Password123!` for all four (override with `DEMO_PASSWORD=...`),
and assumes the local nhost CLI stack's default container name — override
`AUTH_URL` / `POSTGRES_CONTAINER` / `PGUSER` / `PGDATABASE` if yours differs
(check with `docker ps`). It's safe to re-run.

| Email | Org | Role |
|---|---|---|
| owner@orga.test | Org A — Acme Agents | owner |
| editor@orga.test | Org A — Acme Agents | editor |
| viewer@orga.test | Org A — Acme Agents | viewer |
| owner@orgb.test | Org B — Bolt Systems | owner |

## Fallback path: docker-compose (no nhost CLI)

Use this if you can't install the nhost CLI. It stands up Postgres + Hasura +
the functions server; auth is simplified (see note below).

```bash
cp .env.example .env   # set HASURA_GRAPHQL_ADMIN_SECRET, LLM_API_KEY, etc.
docker compose up -d --build
./scripts/apply-metadata-docker.sh http://functions:4000
```

The Postgres container auto-runs, in order: `scripts/init_auth_schema.sql`
(a minimal `auth.users` stand-in — real password hashing/auth.users is
normally owned by nhost's Auth service, which docker-compose doesn't
include), the schema migration, and the seed data.

**Auth note:** without nhost's Auth service, there's no `/v1/auth` endpoint
to sign in against. For docker-compose-only testing, generate a JWT yourself
matching Hasura's expected claims (`x-hasura-user-id`, `x-hasura-default-role:
user`) using `HASURA_GRAPHQL_JWT_SECRET`, or just call the GraphQL API
directly with `x-hasura-admin-secret` for schema/API-level testing. The
frontend's login flow requires the real Auth service — for the actual live
demo, use `nhost up` instead.

Frontend against docker-compose:
```bash
cd frontend
echo "NEXT_PUBLIC_GRAPHQL_URL=http://localhost:1337/v1/graphql" > .env.local
npm install --legacy-peer-deps && npm run dev
```

## LLM API

Set `LLM_API_KEY` (and optionally `LLM_API_URL` / `LLM_MODEL`, which default
to Groq's `llama-3.1-8b-instant` via the OpenAI-compatible chat completions
endpoint) to make real `llm_call` steps hit a real API. **If unset, `llm_call`
steps use a disclosed stub**: a 300ms artificial delay and a response object
with `stub: true`, exactly as the assignment allows.

## Notifications

Set `SLACK_WEBHOOK_URL` to have `notify` steps actually post to Slack.
Unset, they log to console instead (also disclosed, same reasoning as the
LLM stub).

## Running the engine tests

The core execution engine (retries, approval-gate pause/resume, Layer-2 role
+ quota checks) is tested end-to-end against an in-memory mock of the Hasura
admin GraphQL API — no live Hasura needed:

```bash
cd functions
npm install
npm test
```

13 tests cover: full run completion, `http_request` retry-then-succeed,
`conditional_branch` reading the real prior output, quota increment,
approval-gate pause, a viewer being rejected from approving (403), an editor
approving and the run resuming to completion, a viewer being rejected from
triggering a run (403), and an exhausted quota blocking even an owner (402).

## Walking through the Final Task scenario

1. Sign in as `owner@orga.test`. The seeded workflow **"Support Ticket
   Triage"** already has an `llm_call` → `conditional_branch` →
   `approval_gate` → `http_request` chain and two triggers (manual, db_event).
2. Go to the workflow's run screen, click **Run workflow**. Watch steps
   stream live via the `step_runs` subscription.
3. When it reaches the `approval_gate`, the run shows **Paused** and an
   **Approve and resume** button appears (visible to owner/editor).
   Approve it — the run resumes and streams the remaining `http_request`
   step live, then completes.
4. To demonstrate the second trigger without a button click: insert a row
   into `watched_events` with `workflow_id` set to the seeded workflow's id
   (via the Hasura console or `psql`) — the `watched_events_insert` Event
   Trigger starts a run automatically.
5. Sign out, sign in as `owner@orgb.test`. Confirm: the Org A workflow does
   not appear in the workflow list, `workflows_by_pk(id: "<Org A's id>")`
   returns `null` even with the exact ID pasted in, and `triggerWorkflowRun`
   / `approveStep` against Org A's IDs are rejected — proving isolation isn't
   just "hidden in the UI" but enforced at the GraphQL/Action layer.

## What's left, and how to do it

Everything above is built and tested as far as this environment allows.
[`docs/REMAINING_WORK_GUIDE.md`](docs/REMAINING_WORK_GUIDE.md) is a single
ordered checklist — running it for real with `nhost up`, walking the Final
Task scenario yourself, deploying to nhost Cloud + Vercel, recording, and
submitting — with exact commands and a troubleshooting table at the end.

## Deploying (you'll need to do this part — I have no access to your accounts)

The assignment asks for a hosted app URL + GitHub repo, not just local code.
Rough path, in order:

1. **Push this repo to GitHub.** `git init && git add -A && git commit -m "initial" && git remote add origin <your repo> && git push -u origin main`. `.gitignore` already excludes `node_modules`, `.next`, and `.env*`.
2. **Deploy the backend to nhost Cloud:**
   ```bash
   nhost login
   nhost link          # or `nhost init --remote` for a fresh cloud project
   nhost deploy        # pushes migrations + metadata + functions
   ```
   Set `LLM_API_KEY`, `SLACK_WEBHOOK_URL`, etc. as **Secrets** in the nhost
   dashboard (Settings → Environment Variables) — don't commit real keys.
   After deploying, run the seed SQL against the cloud Postgres instance via
   the nhost dashboard's SQL editor (copy-paste `nhost/seeds/default/001_demo.sql`),
   then set passwords for the seeded users the same way described above,
   pointed at your cloud project's URL instead of `localhost:1337`.
3. **Deploy the frontend to Vercel:**
   ```bash
   cd frontend
   vercel
   ```
   Set `NEXT_PUBLIC_NHOST_SUBDOMAIN`, `NEXT_PUBLIC_NHOST_REGION`, and
   `NEXT_PUBLIC_GRAPHQL_URL` as Vercel environment variables to your nhost
   Cloud project's actual values (shown in the nhost dashboard's Overview
   page after deploy).
4. **Record the Final Task walkthrough** (Loom, QuickTime, OBS — whatever's
   fastest) following the steps in "Walking through the Final Task scenario"
   above, against the deployed URL, not localhost — that's closer to what a
   reviewer will actually click through.
5. **Submit:** GitHub repo link + Vercel URL, per the assignment's stated
   submission format.

## Design write-up

See [`docs/WRITEUP.md`](docs/WRITEUP.md) for schema reasoning, how the two
permission layers are enforced differently, and how the approval-gate
pause/resume is implemented.

## Known trade-offs

- **`@nhost/nhost-js@3.3.1` / `@nhost/react@3.11.2`, not the newer v4/v5
  SDK.** `@nhost/react`'s hooks (`useAuthenticationStatus`,
  `useSignInEmailPassword`, etc.) haven't been updated to the rewritten v4
  SDK as of this writing, so the frontend is pinned to the last version line
  where they're compatible. `npm install --legacy-peer-deps` is required
  because of this pin. Worth revisiting once `@nhost/react` catches up.
- **`triggerWorkflowRun`/`approveStep` run the rest of the workflow
  fire-and-forget inside the same function invocation** rather than handing
  off to a queue. This keeps the demo simple and is what the end-to-end
  tests exercise directly, but a longer-running production workflow would
  want a durable queue/worker instead of relying on the function process
  staying alive.
- **`db_write`'s default target is `step_runs.output`** (i.e., the step's
  own record) rather than an arbitrary user-defined table, since the
  assignment says "saves a result into your own tables" without naming a
  specific target table. `watched_events` is offered as a second concrete
  target so the step type has somewhere real to write when you want one.
