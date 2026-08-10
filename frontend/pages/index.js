import { useState } from 'react';
import { useRouter } from 'next/router';
import { useQuery, useMutation } from '@apollo/client';
import Shell from '../components/Shell';
import QuotaBar from '../components/QuotaBar';
import StatusPill from '../components/StatusPill';
import { useOrg } from '../context/OrgContext';
import { ORG_WORKFLOWS, CREATE_WORKFLOW } from '../lib/graphql';

export default function Dashboard() {
  const { activeOrg, activeOrgId, myRole, memberships } = useOrg();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  const { data, loading, refetch } = useQuery(ORG_WORKFLOWS, {
    variables: { orgId: activeOrgId },
    skip: !activeOrgId,
    fetchPolicy: 'network-only',
  });
  const [createWorkflow, { loading: saving }] = useMutation(CREATE_WORKFLOW);

  const usage = memberships.find((m) => m.organization.id === activeOrgId)?.organization.usage;
  const canCreateWorkflows = myRole === 'owner' || myRole === 'editor';

  async function handleCreate(e) {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await createWorkflow({ variables: { orgId: activeOrgId, name: newName, description: null } });
    setNewName('');
    setCreating(false);
    await refetch();
    router.push(`/workflows/${res.data.insert_workflows_one.id}/build`);
  }

  return (
    <Shell>
      {!activeOrgId ? (
        <p className="eyebrow">No organization membership found for this account yet.</p>
      ) : (
        <>
          <QuotaBar
            used={activeOrg?.quota_used ?? 0}
            limit={activeOrg?.quota_limit ?? 0}
            runsThisMonth={usage?.runs_this_month}
            avgDuration={usage?.avg_run_duration_seconds}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h1 className="section-title" style={{ fontSize: 18 }}>
              Workflows
            </h1>
            {canCreateWorkflows && (
              <button className="btn btn-primary" onClick={() => setCreating((v) => !v)}>
                + New workflow
              </button>
            )}
          </div>

          {creating && (
            <form onSubmit={handleCreate} className="card" style={{ marginBottom: 16, display: 'flex', gap: 10 }}>
              <input
                autoFocus
                placeholder="Workflow name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                style={{ flex: 1 }}
              />
              <button type="submit" className="btn btn-primary" disabled={saving}>
                Create
              </button>
            </form>
          )}

          {loading && <p className="eyebrow">Loading…</p>}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data?.workflows.map((wf) => {
              const lastRun = wf.runs[0];
              return (
                <div
                  key={wf.id}
                  className="card"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
                  onClick={() => router.push(`/workflows/${wf.id}/build`)}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{wf.name}</div>
                    <div className="eyebrow" style={{ marginTop: 4 }}>
                      {wf.steps.length} steps · {wf.triggers.length} trigger{wf.triggers.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    {lastRun ? <StatusPill status={lastRun.status} /> : <span className="eyebrow">Never run</span>}
                    <button
                      className="btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        router.push(`/workflows/${wf.id}/run`);
                      }}
                    >
                      Open →
                    </button>
                  </div>
                </div>
              );
            })}
            {data?.workflows.length === 0 && (
              <p className="eyebrow">No workflows yet in this organization.</p>
            )}
          </div>
        </>
      )}
    </Shell>
  );
}
