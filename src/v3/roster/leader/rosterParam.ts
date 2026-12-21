'use client';

import { useEffect, useRef } from 'react';
import { isOverlayStep, withoutOverlay } from '@/v3/ui/overlayHistory';
import type { LeaderView } from './types';
import type { LeaderRoster } from './useLeaderRoster';

/**
 * Roster's leader tabs in the address (issue 358, same model as the workspace views of issue 336):
 * `?view=team|member` (the key the page and the Open Runsheet button's `?view=team` use) with the campus, team, start date and person beside it. Each tab switch is one
 * history entry, so Back returns to the previous tab; a pick inside a tab only rewrites the entry.
 * An address that names a tab opens it, so a reload or a shared link keeps the place.
 */
export interface RosterAddress {
  view: LeaderView;
  campus?: string;
  team?: number;
  start?: string;
  person?: number;
}

const KEYS = ['view', 'campus', 'team', 'start', 'person'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function id(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

/** The leader place an address names. No tab, or an unknown one, is My roster with nothing else. */
export function parseRoster(search: string): RosterAddress {
  const query = new URLSearchParams(search);
  const tab = query.get('view');
  if (tab !== 'team' && tab !== 'member') return { view: 'mine' };
  const out: RosterAddress = { view: tab };
  const campus = query.get('campus');
  if (campus && /^[A-Za-z]{2,8}$/.test(campus)) out.campus = campus.toUpperCase();
  const team = id(query.get('team'));
  if (team !== undefined) out.team = team;
  const start = query.get('start');
  if (start && DATE.test(start)) out.start = start;
  const person = tab === 'member' ? id(query.get('person')) : undefined;
  if (person !== undefined) out.person = person;
  return out;
}

/** The query with this place in it, every other param kept. My roster carries none. */
export function withRoster(search: string, place: RosterAddress): string {
  const query = new URLSearchParams(search);
  for (const key of KEYS) query.delete(key);
  if (place.view !== 'mine') {
    query.set('view', place.view);
    if (place.campus) query.set('campus', place.campus);
    if (place.team !== undefined) query.set('team', String(place.team));
    if (place.start) query.set('start', place.start);
    if (place.view === 'member' && place.person !== undefined) query.set('person', String(place.person));
  }
  const text = query.toString();
  return text ? '?' + text : '';
}

export function sameRoster(a: RosterAddress, b: RosterAddress): boolean {
  return a.view === b.view && a.campus === b.campus && a.team === b.team && a.start === b.start && a.person === b.person;
}

/** Where the leader views are now. */
export function rosterPlace(leader: Pick<LeaderRoster, 'view' | 'campus' | 'team' | 'start' | 'person'>): RosterAddress {
  if (leader.view === 'mine') return { view: 'mine' };
  return {
    view: leader.view,
    campus: leader.campus ?? undefined,
    team: leader.team?.groupId,
    start: leader.start ?? undefined,
    person: leader.view === 'member' ? leader.person?.personId : undefined,
  };
}

function write(method: 'pushState' | 'replaceState', place: RosterAddress) {
  const entry = method === 'pushState' ? withoutOverlay(window.history.state) : window.history.state;
  window.history[method](entry, '', window.location.pathname + withRoster(window.location.search, place) + window.location.hash);
}

/** Keeps the address and the leader views in step. Leaders only: nothing happens until the views show. */
export function useRosterParam(leader: LeaderRoster): void {
  const latest = useRef(leader);
  latest.current = leader;
  /** A place the address named is being put in place: wait until its tab shows, then only rewrite. */
  const settling = useRef<RosterAddress | null>(null);
  const arrived = useRef(false);

  const put = (place: RosterAddress) => {
    const l = latest.current;
    // Already on screen (a hash step, or Back to the same place): nothing to wait for.
    if (sameRoster(place, rosterPlace(l))) return;
    settling.current = place;
    if (place.view !== l.view) l.setView(place.view);
    if (place.view === 'mine') return;
    if (place.campus && l.campuses.includes(place.campus as never)) l.setCampus(place.campus as never);
    if (place.team !== undefined) l.setTeam(place.team);
    if (place.start) l.setStart(place.start);
    if (place.person !== undefined) l.setPerson(place.person);
  };

  // The address a leader arrives with, once the views can show.
  const { active } = leader;
  useEffect(() => {
    if (!active || arrived.current) return;
    arrived.current = true;
    const place = parseRoster(window.location.search);
    if (place.view !== 'mine') put(place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Back and Forward.
  useEffect(() => {
    if (!active) return;
    const onPop = () => {
      if (isOverlayStep()) return;
      put(parseRoster(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const place = rosterPlace(leader);
  const key = [place.view, place.campus, place.team, place.start, place.person].join('|');
  useEffect(() => {
    if (!active || !arrived.current) return;
    const pending = settling.current;
    if (pending) {
      // The tab the address named is not on screen yet.
      if (pending.view !== place.view) return;
      settling.current = null;
    }
    const named = parseRoster(window.location.search);
    if (sameRoster(named, place)) return;
    // A new tab is a new entry; a pick inside the tab, or a place the address could not fully give, rewrites it.
    write(!pending && named.view !== place.view ? 'pushState' : 'replaceState', place);
    // `place` is read through its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);
}
