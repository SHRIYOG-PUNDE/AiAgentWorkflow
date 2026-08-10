import { useAuthenticationStatus, useSignOut } from '@nhost/react';
import { useRouter } from 'next/router';
import { useEffect } from 'react';
import { useOrg } from '../context/OrgContext';
import { apolloClient } from '../lib/apollo';
import RoleBadge from './RoleBadge';

export default function Shell({ children }) {
  const { isAuthenticated, isLoading } = useAuthenticationStatus();
  const { signOut } = useSignOut();
  const router = useRouter();
  const { memberships, activeOrgId, setActiveOrgId, myRole } = useOrg();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login');
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="app-shell">
        <div className="main">
          <p className="eyebrow">Loading…</p>
        </div>
      </div>
    );
  }

  async function handleSignOut() {
    // Apollo's normalized cache is process-wide. Clear it before changing
    // users so an account can never render another account's prior results.
    await apolloClient.clearStore();
    await signOut();
  }

  return (
    <div className="app-shell">
      <div className="topbar">
        <div className="brand" onClick={() => router.push('/')} style={{ cursor: 'pointer' }}>
          <span className="brand-dot" />
          AGENT WORKFLOW BUILDER
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          {memberships.length > 0 && (
            <select
              value={activeOrgId || ''}
              onChange={(e) => setActiveOrgId(e.target.value)}
              aria-label="Active organization"
            >
              {memberships.map((m) => (
                <option key={m.organization.id} value={m.organization.id}>
                  {m.organization.name}
                </option>
              ))}
            </select>
          )}
          {myRole && <RoleBadge role={myRole} />}
          <button className="btn" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </div>
      <div className="main">{children}</div>
    </div>
  );
}
