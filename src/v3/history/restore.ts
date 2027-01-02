/**
 * Running a restore's field writes and wording what came of it. One refused value does not stop the
 * rest (#487): it is noted, and only a restore that cannot go on stops early.
 */
import { SONG_FIELD_KEY, type PlanFailureReason, type SaveFieldInput, type SaveFieldResult } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { reportActionError } from '@/v3/recovery/appUpdate';

/** After this many Rock errors in a row the rest is not tried: a dead connection must not wait on every field. */
const ROCK_ERRORS_TO_STOP = 3;
const MAX_LISTED = 5;

type StopReason = 'unauthorized' | 'no-answer' | 'rock-errors';

export interface FieldRun {
  saved: number;
  refused: Array<{ write: SaveFieldInput; reason: PlanFailureReason }>;
  /** Changed by someone else since the history was read, and left as it is. */
  changed: SaveFieldInput[];
  /** The save that got no answer: it may have been saved. */
  unanswered: SaveFieldInput | null;
  untried: SaveFieldInput[];
  stop: StopReason | null;
}

export async function runWrites(writes: readonly SaveFieldInput[], save: (write: SaveFieldInput) => Promise<SaveFieldResult>): Promise<FieldRun> {
  const run: FieldRun = { saved: 0, refused: [], changed: [], unanswered: null, untried: [], stop: null };
  let rockErrors = 0;
  /** Activities whose song was not put back, and why: their key belongs to that song and is not written. */
  const songLeft = new Map<number, PlanFailureReason>();
  for (const [index, write] of writes.entries()) {
    const left = write.field === SONG_KEYS_FIELD_KEY ? songLeft.get(write.itemId) : undefined;
    if (left) {
      if (left === 'conflict') run.changed.push(write);
      else run.refused.push({ write, reason: left });
      continue;
    }
    try {
      const result = await save(write);
      if (write.field === SONG_FIELD_KEY && result.status !== 'saved') songLeft.set(write.itemId, result.status === 'conflict' ? 'conflict' : result.reason);
      rockErrors = result.status === 'failed' && result.reason === 'rock-error' ? rockErrors + 1 : 0;
      if (result.status === 'saved') run.saved += 1;
      else if (result.status === 'conflict') run.changed.push(write);
      else {
        run.refused.push({ write, reason: result.reason });
        if (result.reason === 'unauthorized') run.stop = 'unauthorized';
        else if (rockErrors === ROCK_ERRORS_TO_STOP) run.stop = 'rock-errors';
      }
    } catch (error) {
      reportActionError(error);
      run.unanswered = write;
      run.stop = 'no-answer';
    }
    if (run.stop) {
      run.untried = writes.slice(index + 1);
      break;
    }
  }
  return run;
}

/** What became of the deleted activities: the server's answer, or the titles it was never heard about. */
export type ActivitiesRun =
  | { status: 'answered'; came: string[]; failed: Array<{ title: string; error: string }> }
  | { status: 'unanswered' | 'untried'; titles: string[] };

export interface RestoreReport {
  tone: 'ok' | 'warn' | 'bad';
  text: string;
  lists: Array<{ title: string; items: string[] }>;
}

const STOPPED: Record<StopReason, string> = {
  unauthorized: 'You no longer have edit access.',
  'no-answer': 'Rock did not answer.',
  'rock-errors': 'Rock returned three errors in a row.',
};

/** Said instead of the server's message, which can quote what was sent. */
const REFUSED: Record<PlanFailureReason, string> = {
  rejected: 'the old value cannot be saved',
  invalid: 'this field cannot be edited',
  'not-found': 'not found on this runsheet',
  'rock-error': 'Rock returned an error',
  unauthorized: 'no edit access',
  conflict: 'it changed again',
};

const quoted = (title: string) => `“${title}”`;

const shortened = (items: string[]) =>
  items.length > MAX_LISTED ? [...items.slice(0, MAX_LISTED), `and ${items.length - MAX_LISTED} more`] : items;

/** `label` names a field and its activity, never its value. */
export function reportOf(run: FieldRun, activities: ActivitiesRun, total: number, when: string, label: (write: SaveFieldInput) => string): RestoreReport {
  const came = activities.status === 'answered' ? activities.came : [];
  const failed = activities.status === 'answered' ? activities.failed : [];
  const unheard = (status: 'unanswered' | 'untried') => (activities.status === status ? activities.titles.map(quoted) : []);
  const mayNotBeBack = unheard('unanswered');

  const lists = [
    { title: 'Not restored', items: run.refused.map(({ write, reason }) => `${label(write)}: ${REFUSED[reason]}`) },
    { title: 'No answer, so it may have been saved', items: run.unanswered ? [label(run.unanswered)] : [] },
    { title: `Changed again while restoring and left as ${run.changed.length === 1 ? 'it is' : 'they are'}`, items: run.changed.map(label) },
    { title: 'Not tried', items: run.untried.map(label) },
    { title: 'Came back', items: came.map(quoted) },
    { title: 'Did not come back', items: failed.map((f) => `${quoted(f.title)}: ${f.error}`) },
    { title: 'May not have come back. Restore this version again to check: no second copy is made', items: mayNotBeBack },
    { title: 'Deleted activities not tried', items: unheard('untried') },
  ]
    .filter((list) => list.items.length > 0)
    .map((list) => ({ ...list, items: shortened(list.items) }));

  // Only what came back is listed: everything was restored.
  if (lists.every((list) => list.title === 'Came back')) {
    const back = came.length > 0 ? `${deletedActivities(came.length)} came back: ${shortened(came.map(quoted)).join(', ')}. ` : '';
    return { tone: 'ok', text: `Restored the version from ${when}. ${back}It is saved as a new version on top.`, lists: [] };
  }

  const restored = run.unanswered ? 'confirmed restored' : 'restored';
  const counted =
    total > 0
      ? `${run.saved} of ${total} ${total === 1 ? 'field was' : 'fields were'} ${restored}.`
      : mayNotBeBack.length > 0
        ? 'Rock did not answer.'
        : 'Not everything was restored.';
  return {
    tone: run.stop || run.refused.length > 0 || failed.length > 0 ? 'bad' : 'warn',
    text: run.stop ? `Restore stopped: ${STOPPED[run.stop]} ${counted}` : counted,
    lists,
  };
}

export const deletedActivities = (count: number) => `${count} deleted ${count === 1 ? 'activity' : 'activities'}`;
