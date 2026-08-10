const http = require('http');
const crypto = require('crypto');

// Minimal in-memory store mimicking the tables engine.js touches.
const db = {
  organizations: new Map(),
  org_members: new Map(),
  workflows: new Map(),
  workflow_steps: new Map(),
  workflow_runs: new Map(),
  step_runs: new Map(),
  watched_events: new Map(),
};

function uuid() {
  return crypto.randomUUID();
}

function reset() {
  for (const k of Object.keys(db)) db[k].clear();
}

function seed({ org, member, workflow, steps }) {
  db.organizations.set(org.id, { quota_used: 0, quota_limit: 100, ...org });
  db.org_members.set(member.id, member);
  db.workflows.set(workflow.id, workflow);
  for (const s of steps) db.workflow_steps.set(s.id, s);
}

function handleQuery(query, variables) {
  // Extremely small pattern-matcher keyed on distinctive substrings in the
  // query text — good enough to drive engine.js's real code paths for a
  // test double, without pulling in a full GraphQL execution engine.
  if (query.includes('workflows_by_pk')) {
    const wf = db.workflows.get(variables.id);
    if (!wf) return { workflows_by_pk: null };
    const org = db.organizations.get(wf.org_id);
    const steps = [...db.workflow_steps.values()]
      .filter((s) => s.workflow_id === wf.id)
      .sort((a, b) => a.step_order - b.step_order);
    return { workflows_by_pk: { ...wf, organization: org, steps } };
  }

  if (query.includes('org_members(where')) {
    const m = [...db.org_members.values()].find(
      (mm) => mm.user_id === variables.userId && mm.org_id === variables.orgId
    );
    return { org_members: m ? [m] : [] };
  }

  if (query.includes('insert_workflow_runs_one')) {
    const id = uuid();
    db.workflow_runs.set(id, {
      id,
      workflow_id: variables.workflowId,
      status: variables.triggeredByType ? 'running' : 'running',
      triggered_by_type: variables.triggeredByType,
      started_by: variables.startedBy,
    });
    return { insert_workflow_runs_one: { id } };
  }

  if (query.includes('insert_step_runs_one')) {
    const id = uuid();
    db.step_runs.set(id, {
      id,
      workflow_run_id: variables.runId,
      workflow_step_id: variables.stepId,
      status: 'pending',
      input: variables.input,
      attempt_count: 0,
    });
    return { insert_step_runs_one: { id } };
  }

  if (query.includes('update_step_runs_by_pk')) {
    const row = db.step_runs.get(variables.id);
    Object.assign(row, variables.set);
    return { update_step_runs_by_pk: { id: row.id } };
  }

  if (query.includes('update_workflow_runs_by_pk') && query.includes('_set: $set')) {
    const row = db.workflow_runs.get(variables.id);
    Object.assign(row, variables.set);
    return { update_workflow_runs_by_pk: { id: row.id } };
  }

  if (query.includes('update_organizations_by_pk')) {
    const org = db.organizations.get(variables.orgId);
    org.quota_used += 1;
    return { update_organizations_by_pk: { id: org.id } };
  }

  if (query.includes('step_runs_by_pk')) {
    const row = db.step_runs.get(variables.id);
    if (!row) return { step_runs_by_pk: null };
    const step = db.workflow_steps.get(row.workflow_step_id);
    const run = db.workflow_runs.get(row.workflow_run_id);
    const wf = db.workflows.get(run.workflow_id);
    return {
      step_runs_by_pk: {
        ...row,
        workflow_step: { step_order: step.step_order, type: step.type },
        workflow_run: { workflow: { org_id: wf.org_id } },
      },
    };
  }

  if (query.includes('workflow_runs_by_pk')) {
    const run = db.workflow_runs.get(variables.runId);
    const wf = db.workflows.get(run.workflow_id);
    const steps = [...db.workflow_steps.values()]
      .filter((s) => s.workflow_id === wf.id)
      .sort((a, b) => a.step_order - b.step_order);
    return { workflow_runs_by_pk: { id: run.id, workflow: { id: wf.id, org_id: wf.org_id, steps } } };
  }

  if (query.includes('step_runs(') && query.includes('workflow_step: { step_order')) {
    const row = [...db.step_runs.values()].find((sr) => {
      if (sr.workflow_run_id !== variables.runId) return false;
      const step = db.workflow_steps.get(sr.workflow_step_id);
      return step.step_order === variables.order;
    });
    return { step_runs: row ? [{ output: row.output }] : [] };
  }

  throw new Error('mockHasura: unhandled query -> ' + query.slice(0, 80));
}

function start(port) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        const { query, variables } = JSON.parse(body);
        const data = handleQuery(query, variables || {});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data }));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ errors: [{ message: err.message }] }));
      }
    });
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

module.exports = { start, reset, seed, db, uuid };
