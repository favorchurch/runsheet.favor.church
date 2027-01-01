import { deviceMoved, endDocument, newDocumentForTests, noteOtherPerson, resetDeviceTurnForTests } from '@/v3/offline/deviceTurn';

/**
 * Which access the pages of this document may show (issue 647). The newest read decides, by the server's own time of
 * each read and not by the order they arrive in. It is kept outside React too, so that it holds for every shell of
 * this document. ACCESS_ENDED is final: only a full load of the app starts afresh.
 */
export interface ReadAccess {
  /** The stamp of the newest read, once one was made or refused with other access than the load confirmed. */
  revokedBy?: string;
  /** The newest read. Undefined while none is known. */
  newest?: NewestRead;
  /** The layout last given is older than the newest read. */
  layoutRefused?: true;
  /** With ACCESS_ENDED: a read was another person's. The sign-in screen ends a document too, also for the same person. */
  otherPerson?: true;
}

export interface NewestRead {
  stamp: string;
  readAt?: string;
}

/** In place of a stamp: nothing of this document counts any more. No stamp is equal to it. */
export const ACCESS_ENDED = 'ended';

const ENDED: ReadAccess = { revokedBy: ACCESS_ENDED };
const ENDED_BY_ANOTHER: ReadAccess = { revokedBy: ACCESS_ENDED, otherPerson: true };
const NOTHING_LEARNED: ReadAccess = {};
let kept = NOTHING_LEARNED;

/** Two servers' clocks may differ by this much. Within it neither of two reads is the newer one. */
export const CLOCKS_DIFFER_MS = 500;

/** Whether a read is newer than another for sure. One without a time never is, and any with one is newer than that. */
export function isNewer(readAt: string | undefined, than: string | undefined): boolean {
  return Date.parse(readAt ?? '') > (than === undefined ? 0 : Date.parse(than)) + CLOCKS_DIFFER_MS;
}

/** Whether a read may not be shown: it has another stamp than the newest read, and is not newer for sure. */
export function isRefused({ revokedBy, newest }: ReadAccess, stamp: string | null, readAt: string | undefined): boolean {
  if (revokedBy === ACCESS_ENDED) return true;
  const by = newest?.stamp ?? revokedBy;
  return by !== undefined && by !== (stamp ?? '') && !isNewer(readAt, newest?.readAt);
}

const isOver = (was: ReadAccess) => was.revokedBy === ACCESS_ENDED || kept.revokedBy === ACCESS_ENDED || deviceMoved();

/** The newest read, when one with the same stamp comes in. */
function later(was: NewestRead | undefined, stamp: string, readAt: string | undefined): NewestRead {
  return was?.stamp === stamp && !(Date.parse(readAt ?? '') > Date.parse(was.readAt ?? '')) ? was : { stamp, readAt };
}

/** The part of a stamp that is of the person alone (accessStamp.ts). */
const personIn = (stamp: string | undefined) => (stamp?.includes('.') ? stamp.split('.')[0] : undefined);

/** Whether both stamps say whose they are, and it is not the same person. */
function otherPerson(stamp: string | undefined, than: string | undefined): boolean {
  const [one, two] = [personIn(stamp), personIn(than)];
  return one !== undefined && two !== undefined && one !== two;
}

/** Whether a page was read for another person than the newest read. It is not drawn, and takeRead ends the document. */
export function isOfAnother({ newest }: Pick<ReadAccess, 'newest'>, stamp: string | null): boolean {
  return otherPerson(stamp ?? undefined, newest?.stamp);
}

/**
 * Takes a page's read, unless it is refused. A page read for another person than the newest read says that somebody
 * else signed in meanwhile: the shell around it still names the earlier one, so this document ends.
 */
export function takeRead(was: ReadAccess, stamp: string | null, readAt: string | undefined): ReadAccess {
  if (isOver(was)) return was.otherPerson ? was : ENDED;
  if (isRefused(was, stamp, readAt)) return was.revokedBy === undefined ? { ...was, revokedBy: was.newest?.stamp } : was;
  const by = stamp ?? '';
  if (isOfAnother(was, by)) return ENDED_BY_ANOTHER;
  const newest = later(was.newest, by, readAt);
  if (newest === was.newest) return was;
  return { ...was, newest, revokedBy: was.newest?.stamp === by ? was.revokedBy : by };
}

/**
 * Takes the layout of a load or a refresh, unless it is refused. One for another person than the newest read ends this
 * document, as a page's read does: a draft of the earlier person may be on screen, kept, or on its way to a Save.
 */
export function takeLayout(was: ReadAccess, stamp: string | null | undefined, readAt: string | undefined): ReadAccess {
  if (isOver(was)) return was.otherPerson ? was : ENDED;
  if (isRefused(was, stamp ?? null, readAt)) return { revokedBy: was.newest?.stamp ?? was.revokedBy, newest: was.newest, layoutRefused: true };
  if (!stamp) return NOTHING_LEARNED;
  if (isOfAnother(was, stamp)) return ENDED_BY_ANOTHER;
  return { revokedBy: was.revokedBy === undefined ? undefined : stamp, newest: later(was.newest, stamp, readAt) };
}

/** What a shell starts from. A read elsewhere with the access its own layout confirmed changes nothing. */
export function startAccess(confirmed: string | null | undefined, readAt?: string): ReadAccess {
  if (deviceMoved()) endAccess();
  return confirmed ? takeLayout(kept, confirmed, readAt) : kept;
}

export function keepAccess(access: ReadAccess): void {
  if (access.otherPerson) noteOtherPerson();
  if (access.revokedBy === ACCESS_ENDED) endAccess();
  else if (kept.revokedBy !== ACCESS_ENDED) kept = access;
}

/** Nobody is let in any more, or not known to be. This document shows, claims and keeps nothing from here on. */
export function endAccess(): ReadAccess {
  endDocument();
  kept = ENDED;
  return kept;
}

/** As a new load of the app in this tab. */
export function newLoadForTests(): void {
  newDocumentForTests();
  kept = NOTHING_LEARNED;
}

/** As a new load on a device nobody has used. */
export function resetReadAccessForTests(): void {
  resetDeviceTurnForTests();
  kept = NOTHING_LEARNED;
}
