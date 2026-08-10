const { gqlAdmin } = require('./hasuraClient');

const RETRY_ATTEMPTS = 2; // 1 initial try + 1 retry
const RETRY_DELAY_MS = 500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Layer 2, part A: "is this caller allowed to even start a run in this org?"
// This is business logic (quota, role) sitting on top of, not instead of,
// Layer 1's row permissions — the caller could only see the workflow at all
// because Layer 1 already scoped it to their org.
// ---------------------------------------------------------------------------
async function getCallerRoleInOrg(userId, orgId) {
  const data = await gqlAdmin(
    `query ($userId: uuid!, $orgId: uuid!) {
      org_members(where: { user_id: { _eq: $userId }, org_id: { _eq: $orgId } }) {
        id
        role
      }
    }`,
    { userId, orgId }
  );
  return data.org_members[0] || null; // null => not a member of this org at all
}

async function getWorkflowWithOrg(workflowId) {
  const data = await gqlAdmin(
    `query ($id: uuid!) {
      workflows_by_pk(id: $id) {
        id
        org_id
        organization {
          id
          quota_limit
          quota_used
        }
        steps(order_by: { step_order: asc }) {
          id
          step_order
          type
          config
        }
      }
    }`,
    { id: workflowId }
  );
  return data.workflows_by_pk;
}

class HandlerError extends Error {
  constructor(message, code = 400) {
    super(message);
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// triggerWorkflowRun — the full pipeline described in the assignment
// ---------------------------------------------------------------------------
async function triggerWorkflowRun({ workflowId, callerUserId, triggeredByType = 'manual' }) {
  const workflow = await getWorkflowWithOrg(workflowId);
  if (!workflow) throw new HandlerError('Workflow not found', 404);

  let startedByMemberId = null;

  // Manual/webhook triggers coming from an authenticated user must pass the
  // owner/editor check. Scheduled and db_event triggers are system-initiated
  // (no human caller) so this check is skipped for them, mirroring how a
  // cron job or DB event isn't "a person" who can hold an org role — the
  // workflow's own existence in that org is the authorization for those.
  if (callerUserId) {
    const membership = await getCallerRoleInOrg(callerUserId, workflow.org_id);
    if (!membership || !['owner', 'editor'].includes(membership.role)) {
      throw new HandlerError(
        'Only an owner or editor in this workflow\'s organization may trigger a run',
        403
      );
    }
    startedByMemberId = membership.id;
  }

  if (workflow.organization.quota_used >= workflow.organization.quota_limit) {
    throw new HandlerError('Organization quota exhausted for this period', 402);
  }

  const runData = await gqlAdmin(
    `mutation ($workflowId: uuid!, $triggeredByType: trigger_type!, $startedBy: uuid) {
      insert_workflow_runs_one(object: {
        workflow_id: $workflowId,
        status: running,
        triggered_by_type: $triggeredByType,
        started_by: $startedBy
      }) { id }
    }`,
    { workflowId, triggeredByType, startedBy: startedByMemberId }
  );
  const runId = runData.insert_workflow_runs_one.id;

  // Fire-and-forget: respond to the caller quickly, keep executing steps in
  // the background. (In a single-process demo deployment this still runs to
  // completion because the function process stays alive for the request;
  // for a stricter production setup this would hand off to a queue.)
  executeRun(workflow, runId).catch((err) => {
    console.error(`Run ${runId} crashed:`, err);
    gqlAdmin(
      `mutation ($id: uuid!, $error: String!) {
        update_workflow_runs_by_pk(pk_columns: { id: $id }, _set: { status: failed, error: $error, completed_at: "now()" }) { id }
      }`,
      { id: runId, error: String(err.message || err) }
    ).catch(() => {});
  });

  return { run_id: runId, status: 'running' };
}

async function executeRun(workflow, runId) {
  let previousOutput = null;

  for (const step of workflow.steps) {
    const stepRun = await createStepRun(runId, step.id, previousOutput);
    await setStepRunStatus(stepRun.id, 'running', { started_at: 'now()' });

    let result;
    try {
      result = await dispatchStep(step, previousOutput, { runId, orgId: workflow.org_id });
    } catch (err) {
      await setStepRunStatus(stepRun.id, 'failed', {
        error: String(err.message || err),
        finished_at: 'now()',
      });
      await setRunStatus(runId, 'failed', { error: `Step ${step.step_order} (${step.type}) failed: ${err.message}` });
      return;
    }

    if (result.paused) {
      // approval_gate: stop the loop here. approveStep() resumes execution
      // later by re-invoking the remainder of this same function.
      await setStepRunStatus(stepRun.id, 'awaiting_approval', { output: result.output ?? null });
      await setRunStatus(runId, 'paused');
      return;
    }

    await setStepRunStatus(stepRun.id, 'succeeded', {
      output: result.output ?? null,
      attempt_count: result.attempts ?? 1,
      finished_at: 'now()',
    });

    previousOutput = result.output;
  }

  await setRunStatus(runId, 'completed', { completed_at: 'now()' });
  await incrementQuota(workflow.org_id);
}

// Resume execution after an approval_gate has been cleared. Re-fetches the
// remaining steps (those with step_order greater than the approved step)
// and continues the same loop shape as executeRun.
async function resumeRunAfterApproval(runId, approvedStepOrder) {
  const data = await gqlAdmin(
    `query ($runId: uuid!) {
      workflow_runs_by_pk(id: $runId) {
        id
        workflow {
          id
          org_id
          steps(order_by: { step_order: asc }) { id step_order type config }
        }
      }
    }`,
    { runId }
  );
  const run = data.workflow_runs_by_pk;
  const remainingSteps = run.workflow.steps.filter((s) => s.step_order > approvedStepOrder);

  await setRunStatus(runId, 'running');

  // Get the approved step's output to use as previousOutput for whatever
  // comes right after it (conditional_branch etc. still work post-approval).
  const approvedOutputData = await gqlAdmin(
    `query ($runId: uuid!, $order: Int!) {
      step_runs(
        where: { workflow_run_id: { _eq: $runId }, workflow_step: { step_order: { _eq: $order } } }
        limit: 1
      ) { output }
    }`,
    { runId, order: approvedStepOrder }
  );
  let previousOutput = approvedOutputData.step_runs[0]?.output ?? null;

  for (const step of remainingSteps) {
    const stepRun = await createStepRun(runId, step.id, previousOutput);
    await setStepRunStatus(stepRun.id, 'running', { started_at: 'now()' });

    let result;
    try {
      result = await dispatchStep(step, previousOutput, { runId, orgId: run.workflow.org_id });
    } catch (err) {
      await setStepRunStatus(stepRun.id, 'failed', { error: String(err.message || err), finished_at: 'now()' });
      await setRunStatus(runId, 'failed', { error: `Step ${step.step_order} (${step.type}) failed: ${err.message}` });
      return;
    }

    if (result.paused) {
      await setStepRunStatus(stepRun.id, 'awaiting_approval', { output: result.output ?? null });
      await setRunStatus(runId, 'paused');
      return;
    }

    await setStepRunStatus(stepRun.id, 'succeeded', {
      output: result.output ?? null,
      attempt_count: result.attempts ?? 1,
      finished_at: 'now()',
    });
    previousOutput = result.output;
  }

  await setRunStatus(runId, 'completed', { completed_at: 'now()' });
  await incrementQuota(run.workflow.org_id);
}

// ---------------------------------------------------------------------------
// Step dispatch
// ---------------------------------------------------------------------------
async function dispatchStep(step, previousOutput, ctx) {
  switch (step.type) {
    case 'llm_call':
      return withRetry(() => callLlm(step.config, previousOutput));
    case 'http_request':
      return withRetry(() => callHttp(step.config, previousOutput));
    case 'db_write':
      return { output: await dbWrite(step.config, previousOutput, ctx) };
    case 'notify':
      // Actual delivery happens in the step_runs_notify_dispatch Event
      // Trigger once this step_run row is written; here we just pass data
      // through so the record exists for that trigger to react to.
      return { output: { notified: true, message: step.config?.message ?? null } };
    case 'conditional_branch':
      return { output: evaluateConditionalBranch(step.config, previousOutput) };
    case 'approval_gate':
      return { paused: true, output: { reason: 'awaiting_approval', required_role: ['owner', 'editor'] } };
    default:
      throw new Error(`Unknown step type: ${step.type}`);
  }
}

async function withRetry(fn) {
  let lastErr;
  for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt++) {
    try {
      const output = await fn();
      return { output, attempts: attempt };
    } catch (err) {
      lastErr = err;
      if (attempt < RETRY_ATTEMPTS) await sleep(RETRY_DELAY_MS);
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------------------
// llm_call — real call if LLM_API_KEY is set, otherwise a disclosed stub
// ---------------------------------------------------------------------------
async function callLlm(config, previousOutput) {
  const prompt = interpolate(config?.prompt ?? '', previousOutput);
  const apiKey = process.env.LLM_API_KEY;
  const apiUrl = process.env.LLM_API_URL || 'https://api.groq.com/openai/v1/chat/completions';
  const model = process.env.LLM_MODEL || 'llama-3.1-8b-instant';

  if (!apiKey) {
    // Disclosed stub path — used when no LLM key is configured, per the
    // assignment's explicit allowance for this.
    await sleep(300);
    return {
      stub: true,
      note: 'LLM_API_KEY not set — this is a stubbed response with an artificial delay.',
      prompt,
      text: `Stubbed LLM response for prompt: "${prompt}"`,
    };
  }

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    throw new Error(`LLM API returned ${res.status}: ${await res.text()}`);
  }
  const json = await res.json();
  const text = json.choices?.[0]?.message?.content ?? '';
  return { stub: false, prompt, text, raw: json };
}

// ---------------------------------------------------------------------------
// http_request — generic call to any external API
// ---------------------------------------------------------------------------
async function callHttp(config, previousOutput) {
  const url = interpolate(config?.url ?? '', previousOutput);
  const method = config?.method || 'GET';
  const headers = config?.headers || {};
  const body = config?.body ? JSON.stringify(interpolateDeep(config.body, previousOutput)) : undefined;

  const res = await fetch(url, { method, headers, body });
  const contentType = res.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    throw new Error(`HTTP ${method} ${url} returned ${res.status}`);
  }
  return { status: res.status, body: payload };
}

// ---------------------------------------------------------------------------
// db_write — persist a result into our own tables (step_runs.output IS the
// canonical record; config can optionally also target watched_events as a
// simple "write into our own tables" example beyond step_runs itself).
// ---------------------------------------------------------------------------
async function dbWrite(config, previousOutput, ctx) {
  const record = interpolateDeep(config?.record ?? previousOutput, previousOutput);
  if (config?.target === 'watched_events') {
    const data = await gqlAdmin(
      `mutation ($workflowId: uuid!, $orgId: uuid!, $payload: jsonb!) {
        insert_watched_events_one(object: { workflow_id: $workflowId, org_id: $orgId, payload: $payload }) { id }
      }`,
      { workflowId: config.workflow_id, orgId: ctx.orgId, payload: record }
    );
    return { written_to: 'watched_events', id: data.insert_watched_events_one.id };
  }
  // Default: the write IS this step_run's output column, which is itself a
  // row in our own `step_runs` table — satisfying "saves a result into your
  // own tables" without inventing an arbitrary side table when none is named.
  return { written_to: 'step_runs.output', record };
}

// ---------------------------------------------------------------------------
// conditional_branch — if/else based on the previous step's output
// ---------------------------------------------------------------------------
function evaluateConditionalBranch(config, previousOutput) {
  const field = config?.field; // dot path into previousOutput, e.g. "text"
  const operator = config?.operator || 'contains'; // contains | equals | truthy
  const value = config?.value;

  const actual = field ? getPath(previousOutput, field) : previousOutput;
  let matched;
  switch (operator) {
    case 'equals':
      matched = actual === value;
      break;
    case 'contains':
      matched = typeof actual === 'string' && actual.includes(value);
      break;
    case 'truthy':
    default:
      matched = Boolean(actual);
  }

  return {
    matched,
    branch: matched ? config?.on_true ?? 'true' : config?.on_false ?? 'false',
    evaluated_value: actual,
  };
}

function getPath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function interpolate(template, previousOutput) {
  if (typeof template !== 'string') return template;
  return template.replace(/\{\{\s*previous\.([\w.]+)\s*\}\}/g, (_, path) => {
    const val = getPath(previousOutput, path);
    return val === undefined ? '' : String(val);
  });
}

function interpolateDeep(value, previousOutput) {
  if (typeof value === 'string') return interpolate(value, previousOutput);
  if (Array.isArray(value)) return value.map((v) => interpolateDeep(v, previousOutput));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolateDeep(v, previousOutput)]));
  }
  return value;
}

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------
async function createStepRun(runId, stepId, input) {
  const data = await gqlAdmin(
    `mutation ($runId: uuid!, $stepId: uuid!, $input: jsonb) {
      insert_step_runs_one(object: {
        workflow_run_id: $runId,
        workflow_step_id: $stepId,
        status: pending,
        input: $input
      }) { id }
    }`,
    { runId, stepId, input }
  );
  return data.insert_step_runs_one;
}

async function setStepRunStatus(stepRunId, status, extra = {}) {
  const setFields = { status, ...extra };
  await gqlAdmin(
    `mutation ($id: uuid!, $set: step_runs_set_input!) {
      update_step_runs_by_pk(pk_columns: { id: $id }, _set: $set) { id }
    }`,
    { id: stepRunId, set: setFields }
  );
}

async function setRunStatus(runId, status, extra = {}) {
  await gqlAdmin(
    `mutation ($id: uuid!, $set: workflow_runs_set_input!) {
      update_workflow_runs_by_pk(pk_columns: { id: $id }, _set: $set) { id }
    }`,
    { id: runId, set: { status, ...extra } }
  );
}

async function incrementQuota(orgId) {
  await gqlAdmin(
    `mutation ($orgId: uuid!) {
      update_organizations_by_pk(pk_columns: { id: $orgId }, _inc: { quota_used: 1 }) { id }
    }`,
    { orgId }
  );
}

// ---------------------------------------------------------------------------
// approveStep — Layer 2, part B: the approval-gate resume decision.
// This is exactly the case the assignment calls out as unable to be a plain
// database permission: it's a mid-execution transition (awaiting_approval ->
// running the rest of the workflow), not a row a client could just update.
// ---------------------------------------------------------------------------
async function approveStep({ stepRunId, callerUserId }) {
  if (!callerUserId) throw new HandlerError('Not authenticated', 401);

  const data = await gqlAdmin(
    `query ($id: uuid!) {
      step_runs_by_pk(id: $id) {
        id
        status
        workflow_run_id
        workflow_step { step_order type }
        workflow_run { workflow { org_id } }
      }
    }`,
    { id: stepRunId }
  );
  const stepRun = data.step_runs_by_pk;
  if (!stepRun) throw new HandlerError('step_run not found', 404);
  if (stepRun.workflow_step.type !== 'approval_gate') {
    throw new HandlerError('This step is not an approval_gate step', 400);
  }
  if (stepRun.status !== 'awaiting_approval') {
    throw new HandlerError(`step_run is not awaiting approval (status: ${stepRun.status})`, 409);
  }

  const orgId = stepRun.workflow_run.workflow.org_id;
  const membership = await getCallerRoleInOrg(callerUserId, orgId);
  if (!membership || !['owner', 'editor'].includes(membership.role)) {
    throw new HandlerError('Only an owner or editor in this organization may approve this step', 403);
  }

  await setStepRunStatus(stepRun.id, 'succeeded', {
    approved_by: membership.id,
    approved_at: 'now()',
    finished_at: 'now()',
  });

  // Resume the rest of the run in the background so the caller gets a fast
  // response; live progress continues to stream via the step_runs
  // subscription exactly like the initial run did.
  resumeRunAfterApproval(stepRun.workflow_run_id, stepRun.workflow_step.step_order).catch((err) => {
    console.error(`Resume after approval failed for run ${stepRun.workflow_run_id}:`, err);
  });

  return {
    step_run_id: stepRun.id,
    step_run_status: 'succeeded',
    workflow_run_status: 'running',
  };
}

module.exports = {
  HandlerError,
  triggerWorkflowRun,
  resumeRunAfterApproval,
  approveStep,
  getCallerRoleInOrg,
  evaluateConditionalBranch, // exported for unit testing
  interpolate, // exported for unit testing
};
