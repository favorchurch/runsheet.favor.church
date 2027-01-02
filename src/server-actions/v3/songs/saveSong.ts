'use server';

import {
  applySongEdit,
  asSongChanges,
  changedDetails,
  checkSong,
  editableSong,
  emptySong,
  normalizeSong,
  sameDetail,
  type SongChanges,
  type SongErrors,
} from '@/lib/v3/songs/edit';
import { APPROVED_STATUS, SONG_CHANNEL_ID, SONG_CHANNEL_TYPE_ID, toSongPage, type RockSongItem } from '@/lib/v3/songs/library';
import type { SongSaveAnswer, SongSaveRefusal } from '@/lib/v3/songs/types';
import { acquireFieldLock, type FieldLock } from '@/lib/v3/fieldLock';
import { parseRockTimestamp } from '@/lib/v3/global/fillToken';
import { rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { relativeTime } from '@/v3/awareness/model';
import { asViewer, isSongId, logFailure, SONG_EDIT_DENIED, SONG_NOT_FOUND } from './internal/asViewer';
import { forgetSharedLibrary } from './internal/sharedSongs';
import { readSongItemNow } from './internal/songItems';

const refuse = (error: string): SongSaveRefusal => ({ ok: false, error });

const INVALID = refuse('This song could not be read from the form. Reload and try again.');
const BUSY = refuse('Someone else is saving this song. Try again.');
const NOT_ALLOWED = refuse('Songs cannot be saved yet. Rock does not let Runsheet change them.');
const NOT_REACHED = refuse('Could not reach Rock. Nothing was saved. Try again.');
const NOT_SAVED = refuse('Rock did not save the song. Try again.');
const UNSURE = refuse('The connection to Rock was lost, so the song may not be saved. Open it again to check.');
const UNSURE_ADD = refuse('The connection to Rock was lost, so the song may not be added. Add it again: it will not be added twice.');
const CHANGED = 'Someone else changed this song. Nothing was saved.';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const saved = (item: RockSongItem): SongSaveAnswer => ({ ok: true, song: toSongPage(item), form: editableSong(item) });
const invalid = (fields: SongErrors): SongSaveRefusal | null => {
  const [first] = Object.values(fields);
  return first ? { ok: false, error: first, fields } : null;
};
/** Rock's 401 or 403: Runsheet has not been given the right to write songs. */
const isNotAllowed = (error: unknown) => [401, 403].includes((error as { status?: number } | null)?.status ?? 0);
const failed = (what: string, error: unknown, otherwise: SongSaveRefusal) => {
  logFailure(what, error);
  return isNotAllowed(error) ? NOT_ALLOWED : otherwise;
};

async function locked(itemId: number, field: string, work: (lock: FieldLock) => Promise<SongSaveAnswer>): Promise<SongSaveAnswer> {
  const lock = await acquireFieldLock(SONG_CHANNEL_ID, itemId, field);
  if (!lock) return BUSY;
  try {
    return await work(lock);
  } finally {
    await lock();
  }
}

/** The item as Rock holds it after a write, or null when it cannot be read. */
async function readBack(what: string, $filter: string) {
  try {
    return { item: await readSongItemNow($filter) };
  } catch (error) {
    logFailure(what, error);
    return null;
  }
}

/**
 * Saves the changed details of a song. `base` holds what the form showed for them and `next` what they are
 * changed to. When Rock holds neither for a detail, nothing is written and the answer gives Rock's values
 * for such details. To keep their own, the person sends them again with the values shown as the base.
 */
export async function saveSong(songId: number, base: SongChanges, next: SongChanges): Promise<SongSaveAnswer> {
  return asViewer<SongSaveAnswer>('song save', async ({ canEdit }) => {
    const path = `/ContentChannelItems/${songId}`;
    const refused = canEdit ? callerRefusal({ method: 'PATCH', path }) : SONG_EDIT_DENIED.error;
    if (refused) return refuse(refused);
    if (!isSongId(songId)) return SONG_NOT_FOUND;
    const was = asSongChanges(base);
    const now = asSongChanges(next);
    if (!was || !now || Object.keys(now).some((detail) => !(detail in was))) return INVALID;
    const errors = invalid(checkSong(now, was));
    if (errors) return errors;

    return locked(songId, 'song', async (lock) => {
      let item;
      try {
        item = await readSongItemNow(`Id eq ${songId}`);
      } catch (error) {
        return failed('song save', error, NOT_REACHED);
      }
      if (item?.ContentChannelId !== SONG_CHANNEL_ID) return SONG_NOT_FOUND;

      const current = editableSong(item);
      // A detail Rock already holds at the new value is done: a save sent again after a lost answer.
      const pending = changedDetails(was, now).filter((detail) => !sameDetail(detail, now, current));
      const conflicts = pending.filter((detail) => !sameDetail(detail, was, current));
      if (conflicts.length) {
        const conflict = Object.fromEntries(conflicts.map((detail) => [detail, current[detail]]));
        // Told from here, as the clock of the person's device may be wrong.
        const at = parseRockTimestamp(item.ModifiedDateTime);
        return { ok: false, error: CHANGED, conflict, ...(at === null ? {} : { when: relativeTime(new Date(at).toISOString(), Date.now()) }) };
      }

      // Only what is still to be written: an untouched detail keeps what Rock holds now.
      const content = applySongEdit(item.Content ?? '', current, Object.fromEntries(pending.map((detail) => [detail, now[detail]])));
      const body = {
        ...(pending.includes('title') ? { Title: normalizeSong(now).title! } : {}),
        ...(content !== (item.Content ?? '') ? { Content: content } : {}),
      };
      if (!Object.keys(body).length) {
        // Perhaps a save sent again: the first one may have ended before it dropped the shared list.
        forgetSharedLibrary();
        return saved(item);
      }
      if (!(await lock.renew())) return BUSY;

      let writeError: unknown;
      try {
        await rockPatch(path, body);
      } catch (error) {
        if (isNotAllowed(error)) return failed('song save', error, NOT_ALLOWED);
        logFailure('song save', error);
        writeError = error;
      }
      // Also after a lost answer: the write may have landed.
      forgetSharedLibrary();
      const after = await readBack('song save read back', `Id eq ${songId}`);
      if (!writeError) return saved(after?.item ?? { ...item, ...body });
      // The write may have landed without an answer, so what Rock holds decides.
      if (!after?.item) return UNSURE;
      const landed = Object.entries(body).every(([field, value]) => after.item![field as keyof typeof body] === value);
      return landed ? saved(after.item) : NOT_SAVED;
    });
  });
}

/**
 * Adds a song to the library. The form makes `guid` once for the new song, so that the same add sent again
 * answers with the song already made.
 */
export async function addSong(guid: string, song: SongChanges): Promise<SongSaveAnswer> {
  return asViewer<SongSaveAnswer>('song add', async ({ canEdit }) => {
    const path = '/ContentChannelItems';
    const refused = canEdit ? callerRefusal({ method: 'POST', path }) : SONG_EDIT_DENIED.error;
    if (refused) return refuse(refused);
    const changes = asSongChanges(song);
    if (typeof guid !== 'string' || !GUID.test(guid) || !changes) return INVALID;
    const full = { ...emptySong(), ...normalizeSong(changes) };
    const errors = invalid(checkSong(full));
    if (errors) return errors;

    return locked(0, `add:${guid.toLowerCase()}`, async (lock) => {
      const byGuid = `Guid eq guid'${guid}'`;
      let made;
      try {
        made = await readSongItemNow(byGuid);
      } catch (error) {
        return failed('song add', error, NOT_REACHED);
      }
      if (made) {
        if (made.ContentChannelId !== SONG_CHANNEL_ID) return INVALID;
        forgetSharedLibrary();
        return saved(made);
      }

      const item = { Title: full.title, Content: applySongEdit('', emptySong(), full), Status: APPROVED_STATUS };
      if (!(await lock.renew())) return BUSY;
      let id = 0;
      let writeError: unknown;
      try {
        id = Number(
          await rockPost(path, { ContentChannelId: SONG_CHANNEL_ID, ContentChannelTypeId: SONG_CHANNEL_TYPE_ID, Guid: guid, ...item }),
        );
      } catch (error) {
        if (isNotAllowed(error)) return failed('song add', error, NOT_ALLOWED);
        logFailure('song add', error);
        writeError = error;
      }
      forgetSharedLibrary();
      const after = await readBack('song add read back', byGuid);
      if (after?.item) return saved(after.item);
      if (!writeError && id > 0) return saved({ Id: id, ...item });
      return after ? NOT_SAVED : UNSURE_ADD;
    });
  });
}
