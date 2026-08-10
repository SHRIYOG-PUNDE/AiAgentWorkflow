# AI Agent Workflow Builder — Handover

## Current local status

The local Nhost stack has been started successfully and all services are
healthy: Postgres, Hasura, Auth, Functions, Storage, Console, Dashboard,
Mailhog, MinIO and Traefik.

The following local acceptance tests have passed:

- Owner manually ran the seeded **Support Ticket Triage** workflow.
- `llm_call` completed using the disclosed stub, and `conditional_branch`
  selected the `escalate` branch.
- `approval_gate` paused the run and owner approval resumed it.
- An editor approved a paused run successfully.
- A viewer could view the workflow but could not run or approve it.
- Hasura metadata was applied successfully and reported consistent.

Demo accounts all use password `Password123!`:

| Email | Organization | Role |
| --- | --- | --- |
| owner@orga.test | Org A — Acme Agents | owner |
| editor@orga.test | Org A — Acme Agents | editor |
| viewer@orga.test | Org A — Acme Agents | viewer |
| owner@orgb.test | Org B — Bolt Systems | owner |

## Run locally again

Open three Ubuntu/WSL terminals.

### Terminal 1 — backend

```bash
cd /mnt/c/Users/Shriyog/Documents/Codex/2026-08-10/wha/outputs/ai-agent-workflow-builder
nhost up
```

If `.secrets` is absent, create it first:

```bash
cp .secrets.example .secrets
# Replace the JWT placeholder with a new value from: openssl rand -hex 32
```

### Terminal 2 — demo users (only after a fresh database/reset)

```bash
cd /mnt/c/Users/Shriyog/Documents/Codex/2026-08-10/wha/outputs/ai-agent-workflow-builder
RESET_DEMO_USERS=true ./scripts/create_demo_users.sh
```

### Terminal 3 — frontend

```bash
cd /mnt/c/Users/Shriyog/Documents/Codex/2026-08-10/wha/outputs/ai-agent-workflow-builder/frontend
npm install --legacy-peer-deps
npm run dev
```

Open `http://localhost:3000`.

## Final local checks before recording/deployment

1. As Org A owner, run **Support Ticket Triage** and observe the live pause.
2. As Org A editor, approve a paused run.
3. As Org A viewer, confirm Run/Approve controls are unavailable.
4. As Org B owner, confirm the Org A workflow is not listed and direct access
   by the Org A workflow ID is denied.
5. Insert a `watched_events` row to prove the DB-event trigger.

```bash
docker exec -i ai-agent-workflow-builder-postgres-1 psql -U postgres -d local -c "
insert into watched_events (workflow_id, org_id, payload) values
('c0000000-0000-0000-0000-000000000001',
 'a0000000-0000-0000-0000-000000000001',
 '{\"source\":\"local-final-task-test\"}'::jsonb);"
```

## Deploy for submission

### 1. Push to GitHub

Create a new, empty GitHub repository, then from the repository root run:

```bash
git init
git add -A
git commit -m "AI Agent Workflow Builder"
git branch -M main
git remote add origin <YOUR_GITHUB_REPOSITORY_URL>
git push -u origin main
```

Do not commit `.secrets`, `frontend/.env.local`, `.nhost/`, `node_modules`, or
`.next`; they are ignored already.

### 2. Deploy backend to Nhost Cloud

1. Sign in to Nhost and create a Cloud project in the dashboard.
2. From this project root:

```bash
nhost login
nhost link
nhost deploy
```

3. In Nhost Cloud settings, set `LLM_API_KEY`, `LLM_API_URL`, `LLM_MODEL` and
   `SLACK_WEBHOOK_URL` only if you need live provider integrations. Empty LLM
   settings use the assignment-permitted disclosed stub.
4. Run the seed SQL in the Nhost Cloud SQL editor, then create the four demo
   Auth users through Auth/signup and link them to `org_members` as done
   locally.

### 3. Deploy frontend to Vercel

Import the GitHub repository into Vercel. Set these environment variables from
your Nhost Cloud project overview page:

```text
NEXT_PUBLIC_NHOST_SUBDOMAIN=<nhost subdomain>
NEXT_PUBLIC_NHOST_REGION=<nhost region>
NEXT_PUBLIC_GRAPHQL_URL=<Nhost Hasura GraphQL endpoint>/v1/graphql
```

Set the Vercel root directory to `frontend`, then deploy.

### 4. Production verification

Repeat the local final checks against the Vercel URL, record the walkthrough,
and submit the GitHub repository URL, Vercel URL, and recording.
