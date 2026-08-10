import { useRouter } from 'next/router';
import { useState, useMemo } from 'react';
import { useQuery, useMutation, useSubscription } from '@apollo/client';
import Shell from '../../../components/Shell';
import StatusPill from '../../../components/StatusPill';
import { useOrg } from '../../../context/OrgContext';
import {
  WORKFLOW_DETAIL,
  TRIGGER_WORKFLOW_RUN,
  APPROVE_STEP,
  STEP_RUNS_SUBSCRIPTION,
  WORKFLOW_RUN_SUBSCRIPTION,
} from '../../../lib/graphql';

export default function RunWorkflow() {
  const router = useRouter();
  const { id } = router.query;
  const { myRole } = useOrg();
  const [runId, setRunId] = useState(null);
  const [error, setError] = useState(null);

  const { data: wfData, loading: wfLoading } = useQuery(WORKFLOW_DETAIL, {
    variables: { id },
    skip: !id,
    fetchPolicy: 'network-only',
  });
  const [triggerRun, { loading: triggering }] = useMutation(TRIGGER_WORKFLOW_RUN);
  const [approveStep, { loading: approving }] = useMutation(APPROVE_STEP);

  const { data: runData } = useSubscription(WORKFLOW_RUN_SUBSCRIPTION, {
    variables: { id: runId },
    skip: !runId,
  });
  const { data: stepData } = useSubscription(STEP_RUNS_SUBSCRIPTION, {
    variables: { runId },
    skip: !runId,
  });

  const canTrigger = myRole === 'owner' || myRole === 'editor';
  const canApprove = myRole === 'owner' || myRole === 'editor';
  const run = runData?.workflow_runs_by_pk;
  const stepRuns = stepData?.step_runs ?? [];

  const awaitingApprovalStep = useMemo(
    () => stepRuns.find((sr) => sr.status === 'awaiting_approval'),
    [stepRuns]
  );

  async function handleRun() {
    setError(null);
    try {
      const res = await triggerRun({ variables: { workflowId: id } });
      setRunId(res.data.triggerWorkflowRun.run_id);
    } catch (e) {
      // Surfaces Layer 2 rejections verbatim: role check (403) or exhausted
      // quota (402) from inside the Action handler.
      setError(e.message.replace('GraphQL error: ', ''));
    }
  }

  async function handleApprove(stepRunId) {
    setError(null);
    try {
      await approveStep({ variables: { stepRunId } });
    } catch (e) {
      setError(e.message.replace('GraphQL error: ', ''));
    }
  }

  if (wfLoading) {
    return (
      <Shell>
        <p className="eyebrow">Loading…</p>
      </Shell>
    );
  }

  if (!wfData?.workflows_by_pk) {
    return (
      <Shell>
        <p className="eyebrow">Workflow not found or access denied.</p>
      </Shell>
    );
  }

  const wf = wfData.workflows_by_pk;

  return (
    <Shell>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <h1 style={{ margin: 0 }}>{wf.name}</h1>
        <button className="btn" onClick={() => router.push(`/workflows/${id}/build`)}>
          ← Edit workflow
        </button>
      </div>
      <p className="eyebrow" style={{ marginBottom: 20 }}>
        {wf.steps.length} steps · {wf.triggers.map((t) => t.type).join(', ') || 'no non-manual triggers'}
      </p>

      {error && (
        <div className="card" style={{ borderColor: 'var(--status-failed)', marginBottom: 16, color: 'var(--status-failed)' }}>
          {error}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24 }}>
        {canTrigger ? (
          <button className="btn btn-primary" onClick={handleRun} disabled={triggering || run?.status === 'running'}>
            {triggering ? 'Starting…' : '▶ Run workflow'}
          </button>
        ) : (
          <span className="eyebrow">Viewers cannot trigger a run.</span>
        )}
        {run && <StatusPill status={run.status} />}
        {run?.error && <span style={{ color: 'var(--status-failed)', fontSize: 13 }}>{run.error}</span>}
      </div>

      {/* Pipeline view — the run's steps rendered as a connected chain with
          live status, per the "circuit" visual language used throughout. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {stepRuns.map((sr, i) => (
          <div key={sr.id}>
            <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                  <span className="eyebrow">#{sr.workflow_step.step_order}</span>
                  <span className="pill" style={{ color: 'var(--accent)' }}>
                    {sr.workflow_step.type}
                  </span>
                  <StatusPill status={sr.status} />
                  {sr.attempt_count > 1 && (
                    <span className="eyebrow">retried ({sr.attempt_count} attempts)</span>
                  )}
                </div>
                {sr.output && (
                  <pre
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 11,
                      color: 'var(--text-dim)',
                      background: 'var(--surface-raised)',
                      padding: 10,
                      borderRadius: 6,
                      overflowX: 'auto',
                      margin: 0,
                    }}
                  >
                    {JSON.stringify(sr.output, null, 2)}
                  </pre>
                )}
                {sr.error && <p style={{ color: 'var(--status-failed)', fontSize: 12, margin: '6px 0 0' }}>{sr.error}</p>}

                {sr.status === 'awaiting_approval' && (
                  <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
                    {canApprove ? (
                      <button className="btn btn-primary" onClick={() => handleApprove(sr.id)} disabled={approving}>
                        {approving ? 'Approving…' : '✓ Approve and resume'}
                      </button>
                    ) : (
                      <span className="eyebrow">Waiting on an owner/editor to approve.</span>
                    )}
                  </div>
                )}
                {sr.approved_by && (
                  <p className="eyebrow" style={{ marginTop: 6 }}>
                    approved at {new Date(sr.approved_at).toLocaleTimeString()}
                  </p>
                )}
              </div>
            </div>
            {i < stepRuns.length - 1 && (
              <div
                style={{
                  width: 2,
                  height: 16,
                  background: 'var(--border)',
                  marginLeft: 24,
                }}
              />
            )}
          </div>
        ))}
        {runId && stepRuns.length === 0 && <p className="eyebrow">Waiting for the first step to start…</p>}
      </div>
    </Shell>
  );
}
