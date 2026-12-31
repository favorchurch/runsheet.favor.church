'use server';

import { headers } from 'next/headers';
import { appMcpOpen } from '@/mcp/enabled';
import type { Connection } from '@/mcp/kernel/app-mcp';
import type {
  ConnectedAssistant,
  EndConnectedAssistantResult,
  ReadConnectedAssistantsResult,
} from '@/v3/shell/connectedAssistants';

const MAX_CONNECTION_ID_LENGTH = 200;

function toConnectedAssistant(connection: Connection): ConnectedAssistant {
  return {
    id: connection.id,
    name: connection.clientName,
    checked: connection.checked === true,
    ...(connection.sendsTo ? { sendsTo: connection.sendsTo } : {}),
    since: connection.createdAt,
    lastUsed: connection.lastUsedAt > connection.createdAt ? connection.lastUsedAt : null,
  };
}

/** The id of the person the browser is signed in as now, or null when nobody is. */
async function signedInPersonId(): Promise<number | null> {
  const { runsheetPorts } = await import('@/mcp/ports');
  const person = await runsheetPorts().browserPerson();
  return person?.personId ?? null;
}

/** Lists only the signed-in person's own connected assistants with browser-safe fields, and the id of that person. */
export async function readConnectedAssistants(): Promise<ReadConnectedAssistantsResult> {
  if (!appMcpOpen()) return { ok: false };
  try {
    const { appMcp } = await import('@/mcp/appMcp');
    const [answer, person] = await Promise.all([appMcp().signIn.connections(), signedInPersonId()]);
    if (!answer.ok || person === null) return { ok: false };
    return { ok: true, person, assistants: answer.connections.map(toConnectedAssistant) };
  } catch {
    return { ok: false };
  }
}

/**
 * Ends one of the signed-in person's own connected assistants using the request's headers. `person` is the id the list
 * was read for. It is only compared with who is signed in now, and never chooses which connection ends.
 */
export async function endConnectedAssistant(id: string, person: number): Promise<EndConnectedAssistantResult> {
  if (!appMcpOpen()) return { ok: false };
  if (typeof id !== 'string' || id.length > MAX_CONNECTION_ID_LENGTH || id.trim().length === 0) {
    return { ok: false };
  }
  if (!Number.isSafeInteger(person) || person <= 0) return { ok: false };
  try {
    const { appMcp } = await import('@/mcp/appMcp');
    const signedIn = await signedInPersonId();
    if (signedIn === null) return { ok: false };
    if (signedIn !== person) return { ok: false, why: 'other-person' };
    const answer = await appMcp().signIn.disconnect(id, await headers());
    return answer.ok || answer.why === 'not-found' ? { ok: true } : { ok: false };
  } catch {
    return { ok: false };
  }
}
