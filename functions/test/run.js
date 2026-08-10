process.env.HASURA_GRAPHQL_GRAPHQL_URL = 'http://localhost:9401/v1/graphql';
process.env.HASURA_GRAPHQL_ADMIN_SECRET = 'test-secret';

const mockHasura = require('./mockHasura');
const flaky = require('./flakyServer');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitUntil(fn, timeoutMs = 3000, intervalMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function main() {
  await mockHasura.start(9401);
  await flaky.start(9402);

  // engine.js is required AFTER env vars are set so hasuraClient picks them up
  const { triggerWorkflowRun, approveStep, HandlerError } = require('../_lib/engine');

  let passed = 0;
  let failed = 0;
  function check(name, cond, detail) {
    if (cond) {
      passed++;
      console.log(`PASS: ${name}`);
    } else {
      failed++;
      console.log(`FAIL: ${name} ${detail ? '- ' + detail : ''}`);
    }
  }

  // -------------------------------------------------------------------
  // Scenario A: full run, no approval gate — llm_call (stub) -> http_request
  // (fails once, retries, succeeds) -> conditional_branch
  // -------------------------------------------------------------------
  mockHasura.reset();
  const orgA = { id: mockHasura.uuid(), quota_used: 0, quota_limit: 100 };
  const ownerMember = { id: mockHasura.uuid(), org_id: orgA.id, user_id: 'user-owner', role: 'owner' };
  const wfA = { id: mockHasura.uuid(), org_id: orgA.id };
  const stepsA = [
    { id: mockHasura.uuid(), workflow_id: wfA.id, step_order: 1, type: 'llm_call', config: { prompt: 'say hi' } },
    {
      id: mockHasura.uuid(),
      workflow_id: wfA.id,
      step_order: 2,
      type: 'http_request',
      config: { url: 'http://localhost:9402/ping', method: 'GET' },
    },
    {
      id: mockHasura.uuid(),
      workflow_id: wfA.id,
      step_order: 3,
      type: 'conditional_branch',
      config: { field: 'body.ok', operator: 'truthy', on_true: 'go', on_false: 'stop' },
    },
  ];
  mockHasura.seed({ org: orgA, member: ownerMember, workflow: wfA, steps: stepsA });

  const resultA = await triggerWorkflowRun({ workflowId: wfA.id, callerUserId: 'user-owner', triggeredByType: 'manual' });
  check('A1: triggerWorkflowRun returns a run_id immediately', !!resultA.run_id);

  const completedA = await waitUntil(() => {
    const run = mockHasura.db.workflow_runs.get(resultA.run_id);
    return run.status === 'completed' || run.status === 'failed';
  });
  const finalRunA = mockHasura.db.workflow_runs.get(resultA.run_id);
  check('A2: run reaches completed status', completedA && finalRunA.status === 'completed', JSON.stringify(finalRunA));

  const httpStepRun = [...mockHasura.db.step_runs.values()].find(
    (sr) => sr.workflow_step_id === stepsA[1].id
  );
  check('A3: http_request step retried once then succeeded', httpStepRun.attempt_count === 2, JSON.stringify(httpStepRun));

  const branchStepRun = [...mockHasura.db.step_runs.values()].find(
    (sr) => sr.workflow_step_id === stepsA[2].id
  );
  check(
    'A4: conditional_branch correctly read previous http output',
    branchStepRun.output.branch === 'go',
    JSON.stringify(branchStepRun.output)
  );

  const orgAfterA = mockHasura.db.organizations.get(orgA.id);
  check('A5: quota incremented on completion', orgAfterA.quota_used === 1, `quota_used=${orgAfterA.quota_used}`);

  // -------------------------------------------------------------------
  // Scenario B: approval_gate pauses the run, then owner approves it
  // -------------------------------------------------------------------
  mockHasura.reset();
  const orgB = { id: mockHasura.uuid(), quota_used: 0, quota_limit: 100 };
  const bOwner = { id: mockHasura.uuid(), org_id: orgB.id, user_id: 'user-owner-b', role: 'owner' };
  const bEditor = { id: mockHasura.uuid(), org_id: orgB.id, user_id: 'user-editor-b', role: 'editor' };
  const bViewer = { id: mockHasura.uuid(), org_id: orgB.id, user_id: 'user-viewer-b', role: 'viewer' };
  mockHasura.db.org_members.set(bEditor.id, bEditor);
  mockHasura.db.org_members.set(bViewer.id, bViewer);
  const wfB = { id: mockHasura.uuid(), org_id: orgB.id };
  const stepsB = [
    { id: mockHasura.uuid(), workflow_id: wfB.id, step_order: 1, type: 'llm_call', config: { prompt: 'step 1' } },
    { id: mockHasura.uuid(), workflow_id: wfB.id, step_order: 2, type: 'approval_gate', config: {} },
    { id: mockHasura.uuid(), workflow_id: wfB.id, step_order: 3, type: 'db_write', config: {} },
  ];
  mockHasura.seed({ org: orgB, member: bOwner, workflow: wfB, steps: stepsB });

  const resultB = await triggerWorkflowRun({ workflowId: wfB.id, callerUserId: 'user-owner-b', triggeredByType: 'manual' });
  const pausedB = await waitUntil(() => mockHasura.db.workflow_runs.get(resultB.run_id).status === 'paused');
  check('B1: run pauses at approval_gate', pausedB);

  const gateStepRun = [...mockHasura.db.step_runs.values()].find((sr) => sr.workflow_step_id === stepsB[1].id);
  check('B2: gate step_run status is awaiting_approval', gateStepRun.status === 'awaiting_approval', gateStepRun.status);

  // Layer 2: viewer must NOT be able to approve
  let viewerRejected = false;
  try {
    await approveStep({ stepRunId: gateStepRun.id, callerUserId: 'user-viewer-b' });
  } catch (err) {
    viewerRejected = err instanceof HandlerError && err.code === 403;
  }
  check('B3: viewer is rejected from approving (403)', viewerRejected);
  check('B3b: gate is still awaiting_approval after rejected attempt', mockHasura.db.step_runs.get(gateStepRun.id).status === 'awaiting_approval');

  // Editor (not just owner) CAN approve per spec ("owner/editor in that org can approve")
  const approveResult = await approveStep({ stepRunId: gateStepRun.id, callerUserId: 'user-editor-b' });
  check('B4: editor approval succeeds', approveResult.step_run_status === 'succeeded');

  const completedB = await waitUntil(() => {
    const run = mockHasura.db.workflow_runs.get(resultB.run_id);
    return run.status === 'completed' || run.status === 'failed';
  });
  const finalRunB = mockHasura.db.workflow_runs.get(resultB.run_id);
  check('B5: run resumes and completes after approval', completedB && finalRunB.status === 'completed', JSON.stringify(finalRunB));

  // -------------------------------------------------------------------
  // Scenario C: Layer 2 role + quota checks on triggerWorkflowRun itself
  // -------------------------------------------------------------------
  mockHasura.reset();
  const orgC = { id: mockHasura.uuid(), quota_used: 5, quota_limit: 5 }; // exhausted
  const cOwner = { id: mockHasura.uuid(), org_id: orgC.id, user_id: 'user-owner-c', role: 'owner' };
  const cViewer = { id: mockHasura.uuid(), org_id: orgC.id, user_id: 'user-viewer-c', role: 'viewer' };
  mockHasura.db.org_members.set(cViewer.id, cViewer);
  const wfC = { id: mockHasura.uuid(), org_id: orgC.id };
  const stepsC = [{ id: mockHasura.uuid(), workflow_id: wfC.id, step_order: 1, type: 'llm_call', config: {} }];
  mockHasura.seed({ org: orgC, member: cOwner, workflow: wfC, steps: stepsC });

  let viewerTriggerRejected = false;
  try {
    await triggerWorkflowRun({ workflowId: wfC.id, callerUserId: 'user-viewer-c', triggeredByType: 'manual' });
  } catch (err) {
    viewerTriggerRejected = err instanceof HandlerError && err.code === 403;
  }
  check('C1: viewer cannot trigger a run (403)', viewerTriggerRejected);

  let quotaRejected = false;
  try {
    await triggerWorkflowRun({ workflowId: wfC.id, callerUserId: 'user-owner-c', triggeredByType: 'manual' });
  } catch (err) {
    quotaRejected = err instanceof HandlerError && err.code === 402;
  }
  check('C2: exhausted quota blocks even an owner (402)', quotaRejected);

  // -------------------------------------------------------------------
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Test harness crashed:', err);
  process.exit(1);
});
