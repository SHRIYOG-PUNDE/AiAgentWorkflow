# Design Write-up

## Schema reasoning

The eight tables map directly onto the assignment's relationship chain
(`org → members → workflows → steps/triggers`, `workflow → runs → step_runs`)
with a ninth, `watched_events`, added purely as the insertable "watched
table" the db_event trigger listens on — it isn't part of the core domain
model, it's plumbing for one trigger type.

A few deliberate choices:

- **`step_runs` carries `input`/`output`/`error`/`attempt_count` plus
  `approved_by`/`approved_at`**, rather than splitting approvals into their
  own table. An approval is a state a step_run passes through, not a
  separate entity with its own lifecycle — keeping it on the row that's
  already being streamed to the frontend means the live subscription doesn't
  need a join to show "who approved this and when."
- **`workflow_runs.status` and `step_runs.status` are enums, not booleans**,
  because a run legitimately has five states (`pending/running/paused/
  completed/failed`) and a step has five distinct ones too, including
  `awaiting_approval` — collapsing these into fewer flags would push status
  logic into application code instead of the type system.
- **`org_usage_monthly` is a Postgres view, not a computed column**, because
  the aggregation (runs this month, average duration) spans `workflow_runs`
  joined through `workflows` back to `organizations` — a computed column
  can only look at its own row, so a view (exposed to Hasura via a manual
  object relationship) was the right tool.
- **No self-service "create an organization" flow.** The `organizations`
  table has no insert permission for the `user` role. Letting any
  authenticated user insert an org would need to atomically also insert
  their own `owner` `org_members` row (a multi-table transaction Hasura
  permissions alone can't express), and the assignment's scenario assumes
  orgs already exist with assigned roles rather than asking for tenant
  self-signup. This is seeded/admin-provisioned instead, and is flagged
  here rather than silently left out.

## The two permission layers, and why they're enforced differently

**Layer 1 (org + role scoping)** lives entirely in Hasura's declarative
permission system, as row-level filters and insert/update checks that
traverse the relationship chain down to `org_members`, e.g. workflows are
only visible/editable when `organization.members.user_id` matches the
caller and `role` is in the allowed set. Because this is a boolean
expression Postgres can push into the query itself, it's airtight against ID
guessing by construction — there's no code path where a row is fetched and
then filtered after the fact; if the join finds no matching `org_members`
row, the row was never in the result set (or the write never happened) to
begin with. Deleting `workflow_runs`/`step_runs` write permissions for the
`user` role entirely was intentional: those tables are only ever mutated
through the Action handler using the admin secret, so there is no raw-update
path a client could use to fake a run status.

Layer 1 also does double duty for **step-level type gating on writes**: the
insert/update checks on `workflow_steps` and `workflow_triggers` add an
`_or` branch requiring `role = owner` specifically when `type` is
`db_write`/`notify` (steps) or `webhook` (triggers). This is still a static,
row-level rule — "is this specific insert's `type` column one of the
sensitive ones, and if so is the caller an owner" — so it belongs in Layer 1
even though it's finer-grained than plain org+role scoping.

**Layer 2 (the Action handler)** exists for exactly the cases that aren't
static row-level rules: whether *this specific call, right now* is allowed
to start a run (role check + quota check, both requiring a live read against
`org_members`/`organizations` at call time, not a property of any row being
written) and whether *this specific call* is allowed to resume a paused run.
Hasura action permissions only support coarse role-based allow/deny with no
row filter, so both `triggerWorkflowRun` and `approveStep` are open to the
generic `user` role at the Hasura layer, and the handler does the real
authorization by querying `org_members` directly. This isn't a workaround —
it's what the assignment specifically describes ("this can't be a database
permission alone, since it's a mid-execution decision").

## Approval-gate pause/resume

`triggerWorkflowRun` runs steps in a sequential loop. Hitting a step with
`type = approval_gate` sets that `step_run.status = awaiting_approval` and
`workflow_run.status = paused`, then **returns** — the loop doesn't block or
poll, it simply stops, and the function call ends. All state needed to
resume later already lives in the database: which run, which step, and
(via `step_order`) which steps remain.

`approveStep` re-derives that state (loads the `step_run`, confirms it's
actually an `approval_gate` step and actually `awaiting_approval` — not
just "some step someone tried to approve"), does the Layer 2 role check
against the caller's `org_members` row, and only then flips the step to
`succeeded` and calls `resumeRunAfterApproval`, which re-queries the
workflow's remaining steps (`step_order >` the approved one) and continues
the exact same execution loop `triggerWorkflowRun` uses. Because both entry
points share the same step-dispatch code, a step behaves identically
whether it ran as part of the initial trigger or after a resume — there's
one engine, not two.

Each status transition (`pending → running → succeeded/failed/
awaiting_approval`) is written as its own mutation as it happens, which is
what the `step_runs` subscription actually renders live in the frontend —
the pause state is not inferred client-side from the absence of progress,
it's an explicit row the client is subscribed to.
