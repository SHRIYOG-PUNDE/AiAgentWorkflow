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

The current Nhost CLI does **not** provide `nhost deploy`. Deployment is
GitHub-based.

1. In the Nhost Cloud dashboard, open the linked **AiAgentWorkflow** project
   (`jgnqwatoumctasfxwywu`, `ap-south-1`).
2. Open the project's GitHub/deployment integration, authorize GitHub if
   prompted, and connect `SHRIYOG-PUNDE/AiAgentWorkflow` on the `main` branch.
3. Push to `main`. Nhost builds and deploys the backend automatically; wait
   for the deployment to report healthy in the dashboard.
4. In Nhost Cloud project secrets/settings, add `LLM_API_KEY`, `LLM_API_URL`,
   `LLM_MODEL`, and `SLACK_WEBHOOK_URL` only when using real integrations.
   Without `LLM_API_KEY`, the app intentionally returns its disclosed stubbed
   LLM response.
5. In the Nhost Cloud SQL editor, run
   `nhost/seeds/default/001_demo.sql`. Then create the demo Auth users and
   add their memberships in `org_members`. The local Docker helper script is
   deliberately local-only and cannot create Cloud users.

If the repository is already connected, a manual CLI deployment can also be
started with:

```bash
nhost deployments new --ref main --follow
```

### 3. Deploy frontend to Vercel

Import the GitHub repository into Vercel. Set these environment variables from
your Nhost Cloud project overview page:

```text
NEXT_PUBLIC_NHOST_SUBDOMAIN=<nhost subdomain>
NEXT_PUBLIC_NHOST_REGION=<nhost region>
NEXT_PUBLIC_GRAPHQL_URL=<Nhost Hasura GraphQL endpoint>/v1/graphql
```

Set the Vercel root directory to `frontend`, then deploy. After Vercel gives
you its production URL, add that URL to the Nhost Auth allowed redirect URLs
and Hasura CORS allowed origins before testing sign-in.

### 4. Production verification

Repeat the local final checks against the Vercel URL, record the walkthrough,
and submit the GitHub repository URL, Vercel URL, and recording.
