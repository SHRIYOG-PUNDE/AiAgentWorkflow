import { useRouter } from 'next/router';
import { useState } from 'react';
import { useQuery, useMutation } from '@apollo/client';
import Shell from '../../../components/Shell';
import StepConfigFields from '../../../components/StepConfigFields';
import { useOrg } from '../../../context/OrgContext';
import { WORKFLOW_DETAIL, ADD_STEP, UPDATE_STEP, DELETE_STEP, ADD_TRIGGER, DELETE_TRIGGER, UPDATE_WORKFLOW } from '../../../lib/graphql';
import {
  STEP_TYPES,
  OWNER_ONLY_STEP_TYPES,
  TRIGGER_TYPES,
  OWNER_ONLY_TRIGGER_TYPES,
  defaultConfigFor,
  defaultTriggerConfigFor,
} from '../../../lib/stepTypes';

export default function BuildWorkflow() {
  const router = useRouter();
  const { id } = router.query;
  const { myRole } = useOrg();
  const [error, setError] = useState(null);

  const { data, loading, refetch } = useQuery(WORKFLOW_DETAIL, {
    variables: { id },
    skip: !id,
    fetchPolicy: 'network-only',
  });
  const [addStep] = useMutation(ADD_STEP);
  const [updateStep] = useMutation(UPDATE_STEP);
  const [deleteStep] = useMutation(DELETE_STEP);
  const [addTrigger] = useMutation(ADD_TRIGGER);
  const [deleteTrigger] = useMutation(DELETE_TRIGGER);
  const [updateWorkflow] = useMutation(UPDATE_WORKFLOW);

  const [newStepType, setNewStepType] = useState('llm_call');
  const [newTriggerType, setNewTriggerType] = useState('manual');
  const [editingHeader, setEditingHeader] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');

  const wf = data?.workflows_by_pk;
  const canEdit = myRole === 'owner' || myRole === 'editor';
  const isOwner = myRole === 'owner';

  async function guarded(fn) {
    setError(null);
    try {
      await fn();
      await refetch();
    } catch (e) {
      // Hasura's permission-denied error surfaces here for anything the
      // client-side role hint didn't already grey out — e.g. an editor
      // trying to sneak a db_write step through devtools. This is Layer 1
      // actually doing its job, not just UI polish.
      setError(e.message.replace('GraphQL error: ', ''));
    }
  }

  async function handleAddStep() {
    const nextOrder = (wf.steps[wf.steps.length - 1]?.step_order ?? 0) + 1;
    await guarded(() =>
      addStep({
        variables: {
          workflowId: id,
          stepOrder: nextOrder,
          type: newStepType,
          name: null,
          config: defaultConfigFor(newStepType),
        },
      })
    );
  }

  async function handleAddTrigger() {
    await guarded(() =>
      addTrigger({
        variables: { workflowId: id, type: newTriggerType, config: defaultTriggerConfigFor(newTriggerType) },
      })
    );
  }

  function startEditingHeader() {
    setNameDraft(wf.name);
    setDescDraft(wf.description || '');
    setEditingHeader(true);
  }

  async function handleSaveHeader() {
    await guarded(() => updateWorkflow({ variables: { id, name: nameDraft, description: descDraft || null } }));
    setEditingHeader(false);
  }

  if (loading) {
    return (
      <Shell>
        <p className="eyebrow">Loading…</p>
      </Shell>
    );
  }

  if (!wf) {
    return (
      <Shell>
        <p className="eyebrow">Workflow not found or access denied.</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4, gap: 16 }}>
        {editingHeader ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} style={{ fontSize: 18, fontWeight: 600 }} />
            <textarea
              placeholder="Description (optional)"
              value={descDraft}
              onChange={(e) => setDescDraft(e.target.value)}
              rows={2}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" onClick={handleSaveHeader}>
                Save
              </button>
              <button className="btn" onClick={() => setEditingHeader(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div>
            <h1 style={{ margin: 0 }}>{wf.name}</h1>
            {wf.description && (
              <p className="eyebrow" style={{ marginTop: 6, maxWidth: 520 }}>
                {wf.description}
              </p>
            )}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          {canEdit && !editingHeader && (
            <button className="btn" onClick={startEditingHeader}>
              Edit name/description
            </button>
          )}
          <button className="btn" onClick={() => router.push(`/workflows/${id}/run`)}>
            Go to run screen →
          </button>
        </div>
      </div>
      <p className="eyebrow" style={{ marginBottom: 20 }}>
        {canEdit ? 'You can edit this workflow.' : 'Read-only — your role is viewer.'}
      </p>

      {error && (
        <div className="card" style={{ borderColor: 'var(--status-failed)', marginBottom: 16, color: 'var(--status-failed)' }}>
          {error}
        </div>
      )}

      <section style={{ marginBottom: 32 }}>
        <h2 className="section-title">Steps</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {wf.steps.map((step) => (
            <StepRow
              key={step.id}
              step={step}
              canEdit={canEdit}
              isOwner={isOwner}
              onUpdate={(config) => guarded(() => updateStep({ variables: { id: step.id, stepOrder: step.step_order, name: step.name, config } }))}
              onDelete={() => guarded(() => deleteStep({ variables: { id: step.id } }))}
            />
          ))}
          {wf.steps.length === 0 && <p className="eyebrow">No steps yet.</p>}
        </div>

        {canEdit && (
          <div className="card" style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
            <select value={newStepType} onChange={(e) => setNewStepType(e.target.value)}>
              {STEP_TYPES.map((t) => (
                <option key={t} value={t} disabled={OWNER_ONLY_STEP_TYPES.has(t) && !isOwner}>
                  {t}
                  {OWNER_ONLY_STEP_TYPES.has(t) ? ' (owner only)' : ''}
                </option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={handleAddStep}>
              + Add step
            </button>
          </div>
        )}
      </section>

      <section>
        <h2 className="section-title">Triggers</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {wf.triggers.map((trig) => (
            <div key={trig.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span className="pill" style={{ color: 'var(--accent)' }}>
                  {trig.type}
                </span>
                {trig.type === 'scheduled' && (
                  <span className="eyebrow" style={{ marginLeft: 10 }}>
                    cron: {trig.config?.cron}
                  </span>
                )}
                {trig.type === 'db_event' && (
                  <span className="eyebrow" style={{ marginLeft: 10 }}>
                    insert a row into watched_events with workflow_id = {id}
                  </span>
                )}
                {trig.type === 'webhook' && (
                  <span className="eyebrow" style={{ marginLeft: 10 }}>
                    call the triggerWorkflowRun Action from an external system
                  </span>
                )}
              </div>
              {canEdit && (
                <button className="btn" onClick={() => guarded(() => deleteTrigger({ variables: { id: trig.id } }))}>
                  Remove
                </button>
              )}
            </div>
          ))}
          {wf.triggers.length === 0 && <p className="eyebrow">No triggers yet — this workflow can only be run manually via the API for now.</p>}
        </div>

        {canEdit && (
          <div className="card" style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
            <select value={newTriggerType} onChange={(e) => setNewTriggerType(e.target.value)}>
              {TRIGGER_TYPES.map((t) => (
                <option key={t} value={t} disabled={OWNER_ONLY_TRIGGER_TYPES.has(t) && !isOwner}>
                  {t}
                  {OWNER_ONLY_TRIGGER_TYPES.has(t) ? ' (owner only)' : ''}
                </option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={handleAddTrigger}>
              + Add trigger
            </button>
          </div>
        )}
      </section>
    </Shell>
  );
}

function StepRow({ step, canEdit, isOwner, onUpdate, onDelete }) {
  const [config, setConfig] = useState(step.config || {});
  const [dirty, setDirty] = useState(false);
  const restricted = OWNER_ONLY_STEP_TYPES.has(step.type) && !isOwner;
  const editable = canEdit && !restricted;

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="eyebrow">#{step.step_order}</span>
          <span className="pill" style={{ color: 'var(--accent)' }}>
            {step.type}
          </span>
          {restricted && <span className="eyebrow">owner-only step — read-only for you</span>}
        </div>
        {canEdit && (
          <div style={{ display: 'flex', gap: 8 }}>
            {dirty && editable && (
              <button
                className="btn btn-primary"
                onClick={() => {
                  onUpdate(config);
                  setDirty(false);
                }}
              >
                Save
              </button>
            )}
            <button className="btn" onClick={onDelete}>
              Delete
            </button>
          </div>
        )}
      </div>
      <fieldset disabled={!editable} style={{ border: 'none', padding: 0, margin: 0 }}>
        <StepConfigFields
          type={step.type}
          config={config}
          onChange={(c) => {
            setConfig(c);
            setDirty(true);
          }}
        />
      </fieldset>
    </div>
  );
}
