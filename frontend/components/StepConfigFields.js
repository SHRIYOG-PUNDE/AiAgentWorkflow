export default function StepConfigFields({ type, config, onChange }) {
  const set = (patch) => onChange({ ...config, ...patch });

  switch (type) {
    case 'llm_call':
      return (
        <textarea
          placeholder="Prompt — use {{ previous.text }} to reference the prior step's output"
          value={config.prompt || ''}
          onChange={(e) => set({ prompt: e.target.value })}
          rows={3}
          style={{ width: '100%' }}
        />
      );

    case 'http_request':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <select value={config.method || 'GET'} onChange={(e) => set({ method: e.target.value })}>
              <option>GET</option>
              <option>POST</option>
              <option>PUT</option>
              <option>DELETE</option>
            </select>
            <input
              placeholder="https://api.example.com/..."
              value={config.url || ''}
              onChange={(e) => set({ url: e.target.value })}
              style={{ flex: 1 }}
            />
          </div>
          <textarea
            placeholder="JSON body (optional)"
            value={config.body ? JSON.stringify(config.body, null, 2) : ''}
            onChange={(e) => {
              try {
                set({ body: e.target.value ? JSON.parse(e.target.value) : null });
              } catch {
                /* ignore invalid JSON while typing */
              }
            }}
            rows={3}
            style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: 12 }}
          />
        </div>
      );

    case 'db_write':
      return (
        <select value={config.target || 'step_runs.output'} onChange={(e) => set({ target: e.target.value })}>
          <option value="step_runs.output">Write into this step's own record (step_runs.output)</option>
          <option value="watched_events">Write into watched_events (can re-trigger a db_event workflow)</option>
        </select>
      );

    case 'notify':
      return (
        <input
          placeholder="Alert message"
          value={config.message || ''}
          onChange={(e) => set({ message: e.target.value })}
          style={{ width: '100%' }}
        />
      );

    case 'conditional_branch':
      return (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            placeholder="field path, e.g. text"
            value={config.field || ''}
            onChange={(e) => set({ field: e.target.value })}
            style={{ width: 140 }}
          />
          <select value={config.operator || 'contains'} onChange={(e) => set({ operator: e.target.value })}>
            <option value="contains">contains</option>
            <option value="equals">equals</option>
            <option value="truthy">is truthy</option>
          </select>
          <input
            placeholder="value"
            value={config.value || ''}
            onChange={(e) => set({ value: e.target.value })}
            style={{ width: 120 }}
          />
          <input
            placeholder="on_true label"
            value={config.on_true || ''}
            onChange={(e) => set({ on_true: e.target.value })}
            style={{ width: 110 }}
          />
          <input
            placeholder="on_false label"
            value={config.on_false || ''}
            onChange={(e) => set({ on_false: e.target.value })}
            style={{ width: 110 }}
          />
        </div>
      );

    case 'approval_gate':
      return <p className="eyebrow">No config needed — pauses the run for an owner/editor to approve.</p>;

    default:
      return null;
  }
}
