'use client';

import { ConnectedWorkspace, type ConnectedWorkspaceProps } from '@/v3/workspace/ConnectedWorkspace';
import type { OfflineIdentity } from './types';

export type ConnectedOfflineWorkspaceProps = ConnectedWorkspaceProps & { identity: OfflineIdentity };

/**
 * Drop-in for the route's ConnectedWorkspace with offline support (A16): the same props, server
 * actions, edit visit (T21), awareness and service actions, plus a device copy for reading offline,
 * offline editing and reconnect reconciliation. `identity` is the signed-in person's Rock id and the
 * runsheet's campus (the cache key).
 */
export function ConnectedOfflineWorkspace(props: ConnectedOfflineWorkspaceProps) {
  return <ConnectedWorkspace {...props} />;
}
