import type { DraftChipState } from '@/v3/sync/SyncChip';
import { formatSavedTime } from '@/v3/sync/SyncChip';

/** The words of Save and Cancel (issue 542): one place, so one change and many changes read alike everywhere. */

/** "1 change", "6 changes". */
export function changes(count: number): string {
  return `${count} ${count === 1 ? 'change' : 'changes'}`;
}

/**
 * A Save that got no answer (issue 786). Try again sends the same Save, which stores nothing twice. The bar leaves
 * the last sentence out: its button says it, and on a phone the words then fit beside the buttons.
 */
export const NO_ANSWER = { lead: 'No answer', rest: ', so it may have been saved' } as const;

/** A Save from a tab older than the app (issue 795): trying again cannot work, so nothing says to. */
export const OUTDATED_SAVE = { lead: 'Not saved', rest: ', reload the page first' } as const;

/** The same after an earlier Save that got no answer: that one may have been stored. */
export const OUTDATED_UNSURE_SAVE = { lead: 'It may have been saved', rest: ', reload the page first' } as const;

/** What the Table's one bar is saying. */
export type DraftBarState =
  | { kind: 'changed'; count: number }
  | { kind: 'saving'; count: number }
  | { kind: 'saved' }
  /** `unanswered`: no answer came, so the server may hold the changes. */
  | { kind: 'failed'; count: number; unanswered?: boolean; outdated?: boolean }
  | { kind: 'partly'; notSaved: number; saved: number }
  | { kind: 'review'; review: number; count: number }
  /** `unkept`: the device does not hold the draft, so only this page does. */
  | { kind: 'offline'; count: number; unkept?: boolean };

/**
 * The bar's text. `rest` is the second half, which a narrow bar hides from sight (a screen reader still hears it),
 * unless it `stays`: something the person has to do.
 */
export function barText(state: DraftBarState): { lead: string; rest?: string; stays?: boolean } {
  switch (state.kind) {
    case 'changed':
      return { lead: changes(state.count), rest: ' not saved' };
    case 'saving':
      return { lead: `Saving ${changes(state.count)}` };
    case 'saved':
      return { lead: 'Saved' };
    case 'failed':
      if (state.outdated) return { ...(state.unanswered ? OUTDATED_UNSURE_SAVE : OUTDATED_SAVE), stays: true };
      if (state.unanswered) return { lead: NO_ANSWER.lead, rest: NO_ANSWER.rest, stays: true };
      return { lead: 'Could not save', rest: ` · ${changes(state.count)} ${state.count === 1 ? 'is' : 'are'} still here` };
    case 'partly':
      return { lead: `${state.notSaved} not saved`, rest: ` · ${state.saved} saved` };
    case 'review':
      return { lead: `${state.review} to review`, rest: ` · ${changes(state.count)} not saved` };
    case 'offline':
      return state.unkept
        ? { lead: changes(state.count), rest: ' · offline, keep this page open', stays: true }
        : { lead: changes(state.count), rest: ' · offline, kept on this device' };
  }
}

/**
 * The header chip that goes with a bar state. None for saved and offline: the chip's own "Saved · 9:47 AM"
 * and "Offline" say those.
 */
export function chipState(state: DraftBarState | null): DraftChipState | undefined {
  switch (state?.kind) {
    case 'changed':
    case 'failed':
      return { kind: 'changed', count: state.count };
    case 'saving':
      return { kind: 'saving' };
    case 'partly':
      return { kind: 'partly', count: state.notSaved };
    case 'review':
      return { kind: 'review', count: state.review };
    default:
      return undefined;
  }
}

/** A new activity has no title until one is typed. Undefined stays undefined: that is the Table. */
function named(activity: string | undefined): string | undefined {
  return activity === undefined ? undefined : activity.trim() || 'this activity';
}

/** "Save 6 changes?" for the Table; with an activity named, the editor's "Save changes to MC2?". */
export function leaveCopy(count: number, title?: string): { title: string; body: string } {
  const one = count === 1;
  const activity = named(title);
  if (activity === undefined) {
    return {
      title: `Save ${changes(count)}?`,
      body: one ? 'It is not stored yet, and nobody else sees it.' : 'They are not stored yet, and nobody else sees them.',
    };
  }
  return {
    title: `Save changes to ${activity}?`,
    body: `${changes(count)} ${one ? 'is' : 'are'} not stored yet, and nobody else sees ${one ? 'it' : 'them'}.`,
  };
}

/** "9:41AM", in the device's clock. */
export function compactTime(ms: number): string {
  return formatSavedTime(ms).replace(/\s/g, '');
}

/** "24 Dec". */
function dateOf(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** "today", or "on 24 Dec" for a draft kept from an earlier day. */
function dayOf(ms: number, now: Date): string {
  return new Date(ms).toDateString() === now.toDateString() ? 'today' : `on ${dateOf(ms)}`;
}

/**
 * The draft found again. `savedAt` is when the draft last changed (ISO). `typedEarlier`: it holds texts with no
 * time of their own, and `savedAt` is when they were found.
 */
export function foundCopy(count: number, savedAt: string, activity?: string, now: Date = new Date(), typedEarlier = false): { what: string; kept: string } {
  const one = count === 1;
  const ms = Date.parse(savedAt);
  const timed = !Number.isNaN(ms);
  const when = timed && !typedEarlier ? ` from ${compactTime(ms)} ${dayOf(ms, now)}` : '';
  const found = timed && typedEarlier ? ` Found on ${dateOf(ms)} at ${compactTime(ms)}, typed earlier.` : '';
  return {
    what: `${changes(count)} to ${named(activity) ?? 'this runsheet'}${when} ${one ? 'was' : 'were'} not saved.${found}`,
    kept: one
      ? 'It is kept on this device only. Nobody else sees it until you save.'
      : 'They are kept on this device only. Nobody else sees them until you save.',
  };
}

/** "Changes to MC2 discarded", or "6 changes discarded" for the Table. */
export function discardedText(count: number, activity?: string): string {
  const name = named(activity);
  return name === undefined ? `${changes(count)} discarded` : `Changes to ${name} discarded`;
}

export const EDITOR_WORDS = {
  newTitle: 'New activity',
  newSub: 'Draft. Others see it after you save.',
  changedSub: 'Not saved yet.',
  offlineSub: 'Offline. Kept on this device.',
  /** Offline where the device does not hold the draft. */
  unkeptSub: 'Offline. Keep this page open.',
} as const;

/** What the first tab says once a second one has taken its draft. */
export const MOVED_WORDS = {
  title: 'Your unsaved changes moved to another tab',
  body: 'Editing is off here until they are saved or discarded there. If that tab is closed, reload this page to pick them up.',
  chip: 'Open in another tab',
} as const;

/** Changes of someone who may no longer edit the runsheet (issue 555). */
export const LOST_WORDS = {
  line: 'You have changes here that were not saved',
  copy: 'Copy my changes',
  copied: 'Copied',
  byHand: 'This browser did not copy them. Copy the text here:',
  remove: 'Delete',
  askTitle: 'Delete your unsaved changes?',
  askBody: 'They are kept on this device only, so they cannot be brought back.',
  failed: 'Could not delete them. Try again.',
} as const;

export const TABLE_FOOT_NOTE = 'Same plan as Cards. Nothing is stored until you save.';
