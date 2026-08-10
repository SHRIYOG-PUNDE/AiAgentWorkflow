const ROLE_COLOR = {
  owner: '#5eead4',
  editor: '#f59e0b',
  viewer: '#8b94a3',
};

export default function RoleBadge({ role }) {
  return (
    <span
      className="pill"
      style={{ color: ROLE_COLOR[role] || '#8b94a3' }}
      title={`Your role in this organization: ${role}`}
    >
      <span className="pill-dot" />
      {role}
    </span>
  );
}
