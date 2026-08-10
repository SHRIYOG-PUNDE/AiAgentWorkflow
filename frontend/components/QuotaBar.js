export default function QuotaBar({ used, limit, runsThisMonth, avgDuration }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const nearLimit = pct >= 90;

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
        <span className="eyebrow">Usage this period</span>
        <span className="eyebrow" style={{ color: nearLimit ? 'var(--status-failed)' : 'var(--text-dim)' }}>
          {used} / {limit} calls
        </span>
      </div>
      <div style={{ height: 6, background: 'var(--surface-raised)', borderRadius: 999, overflow: 'hidden' }}>
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            background: nearLimit ? 'var(--status-failed)' : 'var(--accent)',
            transition: 'width 0.3s ease',
          }}
        />
      </div>
      <div style={{ display: 'flex', gap: 20, marginTop: 12, fontSize: 12, color: 'var(--text-dim)' }}>
        <span>{runsThisMonth ?? 0} runs this month</span>
        {avgDuration != null && <span>avg duration {Math.round(avgDuration)}s</span>}
      </div>
    </div>
  );
}
