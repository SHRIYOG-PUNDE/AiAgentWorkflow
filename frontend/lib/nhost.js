import { NhostClient } from '@nhost/nhost-js';

// In production, NEXT_PUBLIC_NHOST_SUBDOMAIN/REGION point at your deployed
// nhost project. For local dev against `nhost up`, subdomain is "localhost"
// and no region is needed.
export const nhost = new NhostClient({
  subdomain: process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN || 'local',
  region: process.env.NEXT_PUBLIC_NHOST_REGION || undefined,
});
