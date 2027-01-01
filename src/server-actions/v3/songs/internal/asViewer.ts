import 'server-only';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { canUserEditRunsheet } from '@/lib/permissions';
import { SIGNED_OUT_MESSAGE, sessionOrSignedOut } from '@/lib/signedOut';
import type { SongRefusal } from '@/lib/v3/songs/types';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';

export interface SongViewer {
  session: Awaited<ReturnType<typeof getRockSession>>;
  canEdit: boolean;
}

const LOAD_FAILED = 'Could not load songs from Rock. Try again.';

/**
 * Runs a read for a person who may open Runsheet. Anyone else is refused before Rock is read, and a
 * read that fails is an error, never an empty library or a count of zero.
 */
export async function asViewer<T>(what: string, read: (viewer: SongViewer) => Promise<T>): Promise<T | SongRefusal> {
  try {
    const session = await sessionOrSignedOut(getRockSession);
    if (!session) return { ok: false, error: SIGNED_OUT_MESSAGE };
    const access = assertRunsheetViewAccess(session);
    if (!access.allowed) return { ok: false, error: access.error || 'You do not have access to runsheets.' };
    return await read({ session, canEdit: canUserEditRunsheet(session) });
  } catch (error) {
    logFailure(what, error);
    return { ok: false, error: LOAD_FAILED };
  }
}

/** Logs what failed. A Rock error is logged by its status alone: its message holds Rock's answer. */
export function logFailure(what: string, error: unknown): void {
  const status = (error as { status?: unknown } | null)?.status;
  const reason = typeof status === 'number' ? `Rock answered ${status}` : error instanceof Error ? error.message : error;
  console.error(`[v3/songs] ${what} failed`, reason);
}

export const SONG_EDIT_DENIED: SongRefusal = { ok: false, error: 'Only runsheet editors can change songs.' };

export const SONG_NOT_FOUND: SongRefusal = { ok: false, error: 'This song is not in the library.', notFound: true };

export const isSongId = (id: unknown): id is number => Number.isSafeInteger(id) && (id as number) > 0;
