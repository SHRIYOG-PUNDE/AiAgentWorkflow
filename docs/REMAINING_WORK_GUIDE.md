# What's Left, and How to Do It

Everything in the repo (schema, Hasura metadata, Action handler engine,
frontend) is built and tested as far as possible without your own
accounts/machine. What's left is: **run it for real once, then ship it.**
This doc is a single ordered checklist — follow it top to bottom.

Time-box guidance in brackets is a rough estimate, not a rule.

---

## 0. Prerequisites [10 min]

Install, if you don't already have them:

- **Docker Desktop** (or Docker Engine) — nhost runs Postgres/Hasura/Auth in containers
- **nhost CLI** — `curl -L https://raw.githubusercontent.com/nhost/cli/main/get.sh | bash` (see [docs.nhost.io/reference/cli/installation](https://docs.nhost.io/reference/cli/installation) if that changes)
- **Node.js 20+** — for the frontend and functions
- **Vercel CLI** (optional but faster) — `npm i -g vercel`
- A **git** remote to push to (GitHub repo, created empty, no README/license so it doesn't conflict with this one)
- A free **Groq** API key if you want real `llm_call` steps instead of the stub — [console.groq.com/keys](https://console.groq.com/keys), takes 2 minutes, no credit card

---

## 1. Run it locally for real [20 min]

This is the step I couldn't do for you — Hasura never actually ran in the
sandbox I built this in. Everything up to now was verified by simulation
(real Postgres for the schema, a mock GraphQL server for the engine logic).
This step is where you find out if any of the metadata YAML has a typo
Hasura's parser catches that my Python YAML linter didn't.

```bash
cd ai-agent-workflow-builder
nhost up
```

Watch the output. It should apply migrations, apply metadata, run the seed
SQL, and print URLs + an admin secret. If it errors on metadata apply, the
error will name the exact table/permission — 90% of the time it's a typo in
one of the `nhost/metadata/databases/default/tables/*.yaml` files. Fix and
re-run `nhost up`.

Once it's running:
- Open the Hasura console at the URL it printed (usually `localhost:1337`)
- Check **Data** → confirm all 9 tables + the `org_usage_monthly` view exist with relationships
- Check **Actions** → confirm `triggerWorkflowRun` and `approveStep` are listed
- Check **Events** → confirm `watched_events_insert` and `step_runs_notify_dispatch` are listed

If something's missing, it means metadata apply partially failed — scroll up
in the `nhost up` output for the actual error.

---

## 2. Create the seeded demo users [5 min]

The seed data creates the two organizations and the demo workflow, but
deliberately doesn't touch `auth.users` directly — a raw insert fails
against Nhost's real Auth schema (NOT NULL columns like `locale` that a
minimal insert can't safely guess). Instead, run:

```bash
chmod +x scripts/create_demo_users.sh
./scripts/create_demo_users.sh
```

This creates the 4 demo users through Auth's own signup API and links them
into `org_members` by org+role. It prints a sign-in check per user as it
goes — confirm all 4 say `sign-in OK` before moving on. If `POSTGRES_CONTAINER`
doesn't match your container name, check `docker ps` and re-run with
`POSTGRES_CONTAINER=<actual-name> ./scripts/create_demo_users.sh`.

All 4 accounts use password `Password123!` unless you set `DEMO_PASSWORD`.
See the table in README.md for which email maps to which org/role.

---

## 3. Run the frontend against the real backend [10 min]

```bash
cd frontend
cp .env.example .env.local   # already points at localhost:1337
npm install --legacy-peer-deps
npm run dev
```
Open `http://localhost:3000`. Sign in as `owner@orga.test`.

**If subscriptions don't connect** (run screen never shows step status),
check the browser console for a websocket error — the most common cause is
`NEXT_PUBLIC_GRAPHQL_URL` not matching the Hasura URL `nhost up` actually
printed (it's not always exactly `localhost:1337` depending on your nhost
CLI version). Fix `.env.local` and restart `npm run dev`.

---

## 4. Walk the Final Task scenario yourself, end to end [15 min]

This is the actual test — do this before recording anything.

1. **As `owner@orga.test`**: open "Support Ticket Triage" → run screen → click **Run workflow**.
   - Watch the `llm_call` step go pending → running → succeeded (real Groq call if you set `LLM_API_KEY`, otherwise a stubbed response — both are fine, the stub is disclosed on-screen in the step's output JSON)
   - Watch `conditional_branch` evaluate and pick a branch
   - Watch it **pause** at `approval_gate` with an "Approve and resume" button
2. **Sign out, sign in as `editor@orga.test`** (a *different* owner/editor role than who started the run — proves approval isn't tied to "whoever clicked Run"). Go to the same run screen, click **Approve and resume**. Watch the `http_request` step run and the workflow complete.
3. **Prove the second trigger** without a button click: in the Hasura console's Data tab, insert a row into `watched_events` with `workflow_id` = the Support Ticket Triage workflow's id and `org_id` = Org A's id. A new run should start automatically (check the workflow's run history) — this is the `db_event` trigger firing.
4. **Sign out, sign in as `owner@orgb.test`.** Confirm:
   - The workflow list is empty / doesn't show Org A's workflow
   - If you paste Org A's workflow ID directly into the URL (`/workflows/<org-a-id>/run`), it should show nothing or an error — not the workflow
   - There's no way to trigger or approve anything belonging to Org A from this account

If any of these four don't work as described, that's the bug to fix before
moving on — everything downstream (deployment, recording) is pointless if
the core scenario is broken locally.

---

## 5. Push to GitHub [5 min]

```bash
cd ai-agent-workflow-builder
git init
git add -A
git commit -m "AI Agent Workflow Builder"
git branch -M main
git remote add origin <your empty GitHub repo URL>
git push -u origin main
```
`.gitignore` already excludes `node_modules`, `.next`, and `.env*` — double
check `git status` before committing that no `.env.local` or real API keys
snuck in.

---

## 6. Deploy the backend to nhost Cloud [15 min]

```bash
nhost login
nhost link          # attaches this local project to a new/existing cloud project
                     # (or `nhost init --remote` if you haven't created one yet)
nhost deploy         # pushes migrations, metadata, and functions
```

In the nhost dashboard for your cloud project:
- **Settings → Secrets**: add `LLM_API_KEY`, `LLM_API_URL` (if not using the Groq default), `LLM_MODEL`, `SLACK_WEBHOOK_URL` — whichever you're using. Don't commit these to git; they only live here.
- **SQL Editor**: paste and run `nhost/seeds/default/001_demo.sql` against the cloud database (migrations/metadata already deployed by `nhost deploy`, but seed data isn't run automatically on cloud deploys — you do this manually, once).
- Repeat step 2 above (running `create_demo_users.sh`) but pointed at your
  cloud project instead — set `AUTH_URL` to your cloud Auth URL and run the
  SQL parts directly against the cloud DB via the dashboard's SQL editor
  instead of `docker exec`, since there's no local Postgres container in
  the cloud deployment.

---

## 7. Deploy the frontend to Vercel [10 min]

```bash
cd frontend
vercel
```
Follow the prompts (link to a new project, default build settings are fine
since it's already a working Next.js app). Then in the Vercel dashboard for
that project, **Settings → Environment Variables**, add:
- `NEXT_PUBLIC_NHOST_SUBDOMAIN` — from your nhost Cloud project's Overview page
- `NEXT_PUBLIC_NHOST_REGION` — same page
- `NEXT_PUBLIC_GRAPHQL_URL` — the GraphQL endpoint shown on that same page

Redeploy (`vercel --prod`) after adding env vars so they actually take effect.

---

## 8. Re-run the Final Task scenario against the live URL [10 min]

Literally repeat step 4, but on the Vercel URL instead of `localhost:3000`.
Things that work locally but break in production are almost always CORS or
websocket-URL mismatches — if the run screen loads but subscriptions don't
connect, double-check `NEXT_PUBLIC_GRAPHQL_URL` is the `https://` URL (the
app derives the `wss://` subscription URL from it automatically) and that
your nhost Cloud project's CORS settings (Settings → General) allow your
Vercel domain.

---

## 9. Record the walkthrough [10 min]

Loom, QuickTime screen recording, or OBS — whatever's fastest for you.
Record exactly the 4 sub-steps from step 4 above, against the deployed URL.
Keep it short and just show it working; you don't need narration, though a
few sentences explaining what's happening as you click helps a reviewer who
didn't read the write-up first.

---

## 10. Submit

Per the assignment: GitHub repo link + hosted Vercel URL. Double check
before sending:
- [ ] `README.md` setup instructions actually match what you did (update if you deviated)
- [ ] No real API keys committed anywhere in git history (`git log -p -- '*.env*'` to check)
- [ ] The recording link/file is included or linked
- [ ] `docs/WRITEUP.md` is still accurate

The assignment notes earliest-submission gets review priority *only* if the
project actually works — so it's worth spending the extra 20-30 minutes on
step 4 and step 8 rather than rushing past them.

---

## If something breaks: quick triage

| Symptom | Likely cause |
|---|---|
| `nhost up` fails applying metadata | Typo in a `.yaml` file — error message names the table |
| Action returns 500 with no useful message | Check `nhost up`'s function logs — usually `HASURA_GRAPHQL_GRAPHQL_URL`/`HASURA_GRAPHQL_ADMIN_SECRET` env vars aren't reaching the function |
| Subscription never shows step progress | Frontend `NEXT_PUBLIC_GRAPHQL_URL` doesn't match the actual Hasura URL, or websocket blocked by CORS |
| `approveStep` says "not awaiting approval" | You're clicking Approve on a step that already resolved — refresh, the subscription should already reflect current state |
| Org B can see Org A's data | Metadata permission filter didn't apply — re-check the specific table's `select_permissions.filter` in `nhost/metadata/databases/default/tables/` against what's live in the Hasura console's Permissions tab (console can drift from file if you ever edited via console instead of `nhost deploy`) |
| `llm_call` steps error out | `LLM_API_KEY` set but `LLM_API_URL`/`LLM_MODEL` don't match the provider — either unset all three to fall back to the stub, or fix them to match your provider's actual OpenAI-compatible endpoint |
