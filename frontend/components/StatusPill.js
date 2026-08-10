const LABELS = {
  pending: 'Pending',
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  awaiting_approval: 'Awaiting approval',
  paused: 'Paused',
  completed: 'Completed',
};

export default function StatusPill({ status }) {
  const isActive = status === 'running';
  return (
    <span className={`pill status-${status}`}>
      <span className={`pill-dot ${isActive ? 'pulse' : ''}`} />
      {LABELS[status] || status}
    </span>
  );
}
