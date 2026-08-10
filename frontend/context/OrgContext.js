import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@apollo/client';
import { useAuthenticationStatus } from '@nhost/react';
import { MY_MEMBERSHIPS } from '../lib/graphql';

const OrgContext = createContext(null);

export function OrgProvider({ children }) {
  const { isAuthenticated } = useAuthenticationStatus();
  const { data, loading, refetch } = useQuery(MY_MEMBERSHIPS, {
    // The initial anonymous request is correctly filtered to zero rows by
    // Hasura. Wait until Nhost has restored the session, then fetch again
    // with the bearer token instead of retaining that empty cached result.
    skip: !isAuthenticated,
    fetchPolicy: 'network-only',
  });
  const [activeOrgId, setActiveOrgId] = useState(null);

  const memberships = data?.org_members ?? [];

  useEffect(() => {
    // A sign-out/sign-in can change the user without remounting this provider.
    // Never retain the previous user's organization selection.
    if (memberships.length === 0) {
      if (activeOrgId) setActiveOrgId(null);
      return;
    }

    if (!memberships.some((membership) => membership.organization.id === activeOrgId)) {
      setActiveOrgId(memberships[0].organization.id);
    }
  }, [memberships, activeOrgId]);

  const active = useMemo(
    () => memberships.find((m) => m.organization.id === activeOrgId) || null,
    [memberships, activeOrgId]
  );

  const value = {
    loading,
    memberships,
    activeOrgId,
    setActiveOrgId,
    activeOrg: active?.organization ?? null,
    myRole: active?.role ?? null, // 'owner' | 'editor' | 'viewer' | null
    refetchMemberships: refetch,
  };

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg() {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used within OrgProvider');
  return ctx;
}
