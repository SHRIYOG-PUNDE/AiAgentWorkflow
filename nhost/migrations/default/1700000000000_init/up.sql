-- ============================================================================
-- AI Agent Workflow Builder — initial schema
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type org_role as enum ('owner', 'editor', 'viewer');

create type step_type as enum (
  'llm_call',
  'http_request',
  'db_write',
  'notify',
  'conditional_branch',
  'approval_gate'
);

create type trigger_type as enum ('manual', 'webhook', 'scheduled', 'db_event');

create type run_status as enum ('pending', 'running', 'paused', 'completed', 'failed');

create type step_run_status as enum (
  'pending',
  'running',
  'succeeded',
  'failed',
  'awaiting_approval'
);

-- ---------------------------------------------------------------------------
-- organizations
-- ---------------------------------------------------------------------------
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  quota_limit integer not null default 1000,
  quota_used integer not null default 0,
  quota_period_start timestamptz not null default date_trunc('month', now()),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- org_members — links nhost auth.users to an organization with a role
-- ---------------------------------------------------------------------------
create table org_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role org_role not null default 'viewer',
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);

create index idx_org_members_user on org_members(user_id);
create index idx_org_members_org on org_members(org_id);

-- ---------------------------------------------------------------------------
-- workflows
-- ---------------------------------------------------------------------------
create table workflows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  description text,
  created_by uuid references org_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_workflows_org on workflows(org_id);

-- ---------------------------------------------------------------------------
-- workflow_steps
-- ---------------------------------------------------------------------------
create table workflow_steps (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  step_order integer not null,
  type step_type not null,
  name text,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (workflow_id, step_order)
);

create index idx_workflow_steps_workflow on workflow_steps(workflow_id);

-- ---------------------------------------------------------------------------
-- workflow_triggers
-- ---------------------------------------------------------------------------
create table workflow_triggers (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  type trigger_type not null,
  config jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index idx_workflow_triggers_workflow on workflow_triggers(workflow_id);

-- ---------------------------------------------------------------------------
-- workflow_runs
-- ---------------------------------------------------------------------------
create table workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  status run_status not null default 'pending',
  triggered_by_type trigger_type not null default 'manual',
  started_by uuid references org_members(id) on delete set null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  error text
);

create index idx_workflow_runs_workflow on workflow_runs(workflow_id);
create index idx_workflow_runs_status on workflow_runs(status);

-- ---------------------------------------------------------------------------
-- step_runs
-- ---------------------------------------------------------------------------
create table step_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_run_id uuid not null references workflow_runs(id) on delete cascade,
  workflow_step_id uuid not null references workflow_steps(id) on delete cascade,
  status step_run_status not null default 'pending',
  input jsonb,
  output jsonb,
  error text,
  attempt_count integer not null default 0,
  approved_by uuid references org_members(id) on delete set null,
  approved_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz
);

create index idx_step_runs_run on step_runs(workflow_run_id);
create index idx_step_runs_step on step_runs(workflow_step_id);

-- ---------------------------------------------------------------------------
-- watched_events — rows here are the "watched table" for the db_event trigger.
-- Any insert fires a Hasura Event Trigger that starts the linked workflow run.
-- ---------------------------------------------------------------------------
create table watched_events (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_watched_events_workflow on watched_events(workflow_id);

-- ---------------------------------------------------------------------------
-- Aggregation: monthly usage per org (Hasura-exposed view)
-- ---------------------------------------------------------------------------
create view org_usage_monthly as
select
  o.id as org_id,
  o.quota_limit,
  o.quota_used,
  count(wr.id) filter (
    where wr.started_at >= date_trunc('month', now())
  ) as runs_this_month,
  avg(
    extract(epoch from (wr.completed_at - wr.started_at))
  ) filter (
    where wr.completed_at is not null
      and wr.started_at >= date_trunc('month', now())
  ) as avg_run_duration_seconds
from organizations o
left join workflows w on w.org_id = o.id
left join workflow_runs wr on wr.workflow_id = w.id
group by o.id, o.quota_limit, o.quota_used;

-- ---------------------------------------------------------------------------
-- Helper: keep workflows.updated_at fresh
-- ---------------------------------------------------------------------------
create or replace function touch_workflow_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger trg_workflows_updated_at
before update on workflows
for each row execute function touch_workflow_updated_at();
