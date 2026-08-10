-- Seed data implementing the assignment's "Final Task" scenario: two orgs,
-- roles, and the demo workflow — application data only.
--
-- IMPORTANT: this file deliberately does NOT insert into auth.users.
-- hasura-auth's real schema has more NOT NULL columns than a minimal
-- (id, email) insert can satisfy (locale, default_role, password_hash, and
-- possibly others depending on version), and fabricating all of them here
-- is exactly the kind of schema-guessing that breaks across versions.
--
-- Instead: run `scripts/create_demo_users.sh` after this seed applies. It
-- creates the 4 demo users through Auth's own signup API (the officially
-- supported, version-proof way to create a user) and links them into
-- org_members by org+role, so it doesn't matter that their real UUIDs won't
-- match the placeholder ones referenced below — nothing else in the schema
-- depends on the literal UUID value.
--
-- org_members is intentionally NOT seeded here either, for the same reason:
-- there's no valid auth.users row for these org_id/role pairs to reference
-- until create_demo_users.sh has run. The script inserts those rows itself.

-- ---------------------------------------------------------------------------
-- Org A — the org the live walkthrough happens in
-- ---------------------------------------------------------------------------
insert into organizations (id, name, quota_limit, quota_used) values
  ('a0000000-0000-0000-0000-000000000001', 'Org A — Acme Agents', 1000, 0)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Org B — used solely to prove cross-org isolation
-- ---------------------------------------------------------------------------
insert into organizations (id, name, quota_limit, quota_used) values
  ('b0000000-0000-0000-0000-000000000001', 'Org B — Bolt Systems', 1000, 0)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- The demo workflow in Org A: llm_call -> conditional_branch -> approval_gate
-- -> http_request, satisfying "at least 3 step types including one llm_call,
-- one http_request, and one conditional_branch that changes behavior based
-- on the LLM's output" plus an approval_gate for the pause/approve part.
--
-- created_by is left NULL here (it's nullable, informational only, not used
-- by any permission or engine logic) since no org_members row exists yet at
-- seed time. create_demo_users.sh does not need to backfill it.
-- ---------------------------------------------------------------------------
insert into workflows (id, org_id, name, description) values
  (
    'c0000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-000000000001',
    'Support Ticket Triage',
    'Classifies an incoming ticket with an LLM, branches on urgency, requires approval before escalating, then posts to the ticketing API.'
  )
on conflict (id) do nothing;

insert into workflow_steps (workflow_id, step_order, type, name, config) values
  (
    'c0000000-0000-0000-0000-000000000001', 1, 'llm_call', 'Classify ticket',
    '{"prompt": "Classify the urgency of this support ticket as either containing the word urgent or not: \"My production database is down and customers cannot check out.\""}'::jsonb
  ),
  (
    'c0000000-0000-0000-0000-000000000001', 2, 'conditional_branch', 'Branch on urgency',
    '{"field": "text", "operator": "contains", "value": "urgent", "on_true": "escalate", "on_false": "normal_queue"}'::jsonb
  ),
  (
    'c0000000-0000-0000-0000-000000000001', 3, 'approval_gate', 'Human sign-off before escalating', '{}'::jsonb
  ),
  (
    'c0000000-0000-0000-0000-000000000001', 4, 'http_request', 'Post to ticketing API',
    '{"url": "https://httpbin.org/post", "method": "POST", "body": {"escalated": true}}'::jsonb
  )
on conflict do nothing;

-- Two ways to start it: manual (via the Run button) and a db_event trigger.
insert into workflow_triggers (workflow_id, type, config, is_active) values
  ('c0000000-0000-0000-0000-000000000001', 'manual', '{}'::jsonb, true),
  ('c0000000-0000-0000-0000-000000000001', 'db_event', '{"note": "insert a row into watched_events with this workflow_id to auto-start a run"}'::jsonb, true)
on conflict do nothing;
