'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { extractRunsheetCampus, isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { compactName, compactTime, type CompareService, type CompareSlot } from './compareModel';
import { compareOffers, serviceParts } from './services';
import type { ServiceActionsApi, ServiceOption } from './types';
import { useLoad } from './useLoad';

/** The most services compare holds at once (Rico, grill Q1-A). */
export const COMPARE_MAX = 4;

/** "MNL Sunday Service · 11:00 AM · today": a service named in full, for buttons and links. */
export function compareLabel(service: CompareService): string {
  return [service.title, service.time, service.day].filter(Boolean).join(' · ');
}

export function compareService(option: Pick<ServiceOption, 'channelId' | 'name' | 'time'>, now: Date): CompareService {
  return { channelId: option.channelId, ...serviceParts(option, now, { keepCampus: true }), campus: extractRunsheetCampus(option.name) ?? undefined };
}

/** How long the same-day list waits for an idle moment before it is read anyway. */
const IDLE_WAIT_MS = 1500;

/** Resolves when the browser is next idle (at most IDLE_WAIT_MS later), or on the next task without idle callbacks. */
function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve();
      return;
    }
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: IDLE_WAIT_MS });
    else window.setTimeout(resolve, 0);
  });
}

/** Minutes past midnight of "11:00 AM", for ordering the toggles. */
function clockMinutes(time: string): number {
  const match = time.match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);
  if (!match) return Number.MAX_SAFE_INTEGER;
  return ((Number(match[1]) % 12) + (match[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(match[2]);
}

/**
 * `prev` with each of `services` that is not in it yet added as loading, up to COMPARE_MAX. Every add goes
 * through this inside its state updater, so one id is never held twice, however stale the caller's view.
 */
function joined(prev: CompareSlot[], services: readonly CompareService[]): CompareSlot[] {
  const next = [...prev];
  for (const service of services) {
    if (next.length >= COMPARE_MAX) break;
    if (!next.some((slot) => slot.service.channelId === service.channelId)) next.push({ service, status: 'loading' });
  }
  return next.length === prev.length ? prev : next;
}

/** One quick toggle: another service of the same day, or one added from another day or campus. */
export interface CompareToggle {
  service: CompareService;
  /** "4PM", or "BNE 4PM Sun 6 Dec" for a service of another day or campus. */
  text: string;
  /** In compare. */
  on: boolean;
  /** Its plan is being read, or could not be read. */
  state?: 'loading' | 'failed';
  /** Cannot be added now: compare is full or there is no connection. */
  blocked: boolean;
  /** Why it is blocked. */
  reason?: string;
  /** The accessible name: "Compare with ..." or "Remove ... from compare". */
  name: string;
}

/**
 * The services in compare and what turns them on and off (issue 300, issue 323 C6). The workspace
 * holds one for the same-day toggles in its second bar; the full-screen compare holds its own.
 */
export interface CompareSet {
  /** This service. */
  self: CompareService;
  /** This service first, then each one added, in the order added. */
  slots: CompareSlot[];
  /** Every other service of the same campus and day in time order (of a Global event: compareOffers), then any added from elsewhere. */
  toggles: CompareToggle[];
  /** Another service is in compare. */
  active: boolean;
  full: boolean;
  toggle: (channelId: number) => void;
  add: (option: ServiceOption) => void;
  remove: (channelId: number) => void;
  /** Turns compare off: every other service leaves. */
  clear: () => void;
  /**
   * Puts back a compare that was left (issue 330, Back to compare): these services, in this order, read
   * afresh. It needs no listing, so it starts at once.
   */
  restore: (services: readonly CompareService[]) => void;
  /** Reads a service again after it failed. */
  retry: (channelId: number) => void;
  /**
   * What another service holds now, after a Save or a newer read of it: its column shows it at once, and no older
   * read puts the earlier values back.
   */
  update?: (plan: ServicePlan) => void;
  /** Puts exactly these services in compare (Back, Forward or an address naming them). They are read once the service list is. */
  apply: (channelIds: readonly number[]) => void;
  /** `apply` is waiting for the service list. */
  settling: boolean;
  /** A song's title once it has been read ('' until then). */
  songTitle: (songId: number) => string;
  /** Every service the person may read, for the Add picker. */
  services: ServiceOption[];
  listing: 'loading' | 'ready' | 'failed';
  retryListing: () => void;
}

export interface UseCompareSetOptions {
  plan: ServicePlan;
  api: Pick<ServiceActionsApi, 'listServices' | 'loadPlan' | 'loadSong'>;
  now: Date;
  offline: boolean;
  /** Dev fixtures: services already in compare. */
  initial?: readonly number[];
}

/**
 * Keeps the services in compare: reads each one through the same server actions as the workspace,
 * so a service the person may not read is never listed or loaded, and reads song titles only while
 * another service is in compare.
 */
export function useCompareSet({ plan, api, now, offline, initial }: UseCompareSetOptions): CompareSet {
  const self = useMemo(() => compareService({ channelId: plan.channelId, name: plan.name, time: '' }, now), [plan.channelId, plan.name, now]);
  const [slots, setSlots] = useState<CompareSlot[]>(() => [{ service: self, status: 'ready', plan }]);
  const [songs, setSongs] = useState<Record<number, string>>({});
  const requested = useRef(new Set<number>());
  const reads = useRef(new Map<number, number>());
  /** By service, what `update` was last given. */
  const updated = useRef(new Map<number, ServicePlan>());
  const started = useRef(false);
  /** Services an address named, waiting for the listing that tells what they are. */
  const [wanted, setWanted] = useState<readonly number[] | null>(null);
  // A listing that cannot be read leaves no toggles; the timeline is unaffected. It is one light read
  // (runsheet ids and names, from the shared Rock read cache), asked for once the page is idle after
  // its first paint so it never queues ahead of the workspace's own first reads.
  const listing = useLoad(() => whenIdle().then(() => api.listServices({ includeArchived: true })), plan.channelId);
  // Back online after a failed read: try the listing once more so the toggles return without a
  // reload. Only on the offline-to-online change, so a lasting Rock error never retries in a loop.
  const listingFailed = listing.state.status === 'error';
  const retryListing = listing.retry;
  const wasOffline = useRef(offline);
  useEffect(() => {
    const cameBack = wasOffline.current && !offline;
    wasOffline.current = offline;
    if (cameBack && listingFailed) retryListing();
  }, [offline, listingFailed, retryListing]);

  // The workspace refreshes its plan when someone else saves; keep this service's column current.
  useEffect(() => {
    setSlots((prev) => prev.map((slot) => (slot.service.channelId === plan.channelId ? { service: self, status: 'ready', plan } : slot)));
  }, [plan, self]);

  const active = slots.length > 1;

  // Song titles, read once per song across every loaded service (the plan carries only song ids),
  // and only while something is compared: the timeline does not need them.
  useEffect(() => {
    if (!active) return;
    for (const slot of slots) {
      if (slot.status !== 'ready') continue;
      for (const activity of slot.plan.activities) {
        const id = activity.songItemId;
        if (id === null || requested.current.has(id)) continue;
        requested.current.add(id);
        api.loadSong({ songId: id, title: '' }).then(
          (result) => {
            const title = result.success && result.song ? result.song.cleanTitle || result.song.title : '';
            setSongs((prev) => ({ ...prev, [id]: title || 'Song not found' }));
          },
          () => setSongs((prev) => ({ ...prev, [id]: 'Song not found' })),
        );
      }
    }
  }, [active, slots, api]);

  const read = useCallback(
    (service: CompareService) => {
      const id = service.channelId;
      const seq = (reads.current.get(id) ?? 0) + 1;
      reads.current.set(id, seq);
      const settle = (next: CompareSlot) => setSlots((prev) => prev.map((slot) => (slot.service.channelId === id ? next : slot)));
      const settleLatest = (next: CompareSlot) => {
        if (reads.current.get(id) === seq) settle(next);
      };
      settle({ service, status: 'loading' });
      api.loadPlan(id).then(
        (result) => {
          if (!result.success) return settleLatest({ service, status: 'failed' });
          // A read no later than what a Save left was made before it.
          const held = updated.current.get(id);
          settleLatest({ service, status: 'ready', plan: held && result.plan.loadedAt <= held.loadedAt ? held : result.plan });
        },
        () => settleLatest({ service, status: 'failed' }),
      );
    },
    [api],
  );
  const update = useCallback((next: ServicePlan) => {
    const id = next.channelId;
    updated.current.set(id, next);
    // A read on its way was asked before this.
    reads.current.set(id, (reads.current.get(id) ?? 0) + 1);
    setSlots((prev) => prev.map((slot) => (slot.service.channelId === id ? { service: slot.service, status: 'ready', plan: next } : slot)));
  }, []);

  const services = useMemo(
    () => (listing.state.status === 'ready' && listing.state.data.success ? listing.state.data.services : []),
    [listing.state],
  );
  const listingStatus = listing.state.status === 'loading' ? 'loading' : listing.state.status === 'error' || !listing.state.data.success ? 'failed' : 'ready';

  const full = slots.length >= COMPARE_MAX;
  const add = useCallback(
    (option: ServiceOption) => {
      if (offline || slots.length >= COMPARE_MAX || slots.some((slot) => slot.service.channelId === option.channelId)) return;
      const service = compareService(option, now);
      setSlots((prev) => joined(prev, [service]));
      read(service);
    },
    [offline, slots, now, read],
  );
  const remove = useCallback(
    (channelId: number) =>
      setSlots((prev) => (prev.length > 1 && channelId !== plan.channelId ? prev.filter((slot) => slot.service.channelId !== channelId) : prev)),
    [plan.channelId],
  );
  const clear = useCallback(() => {
    // A compare still waiting for the service list is no longer wanted.
    setWanted(null);
    setSlots((prev) => (prev.length > 1 ? prev.filter((slot) => slot.service.channelId === plan.channelId) : prev));
  }, [plan.channelId]);
  const restore = useCallback(
    (others: readonly CompareService[]) => {
      // This replaces what compare holds: this service first, so its id (or a repeated one) is dropped.
      const next = joined([{ service: self, status: 'ready', plan }], others);
      setSlots(next);
      for (const slot of next.slice(1)) read(slot.service);
    },
    [plan, self, read],
  );
  const retry = useCallback(
    (channelId: number) => {
      const slot = slots.find((s) => s.service.channelId === channelId);
      if (slot) read(slot.service);
    },
    [slots, read],
  );

  const apply = useCallback(
    (ids: readonly number[]) => {
      // Repeats and this service go before the cap, so neither takes another service's place.
      const keep = new Set([...new Set(ids)].filter((id) => id !== plan.channelId).slice(0, COMPARE_MAX - 1));
      setSlots((prev) => (prev.every((slot) => slot.service.channelId === plan.channelId || keep.has(slot.service.channelId)) ? prev : prev.filter((slot) => slot.service.channelId === plan.channelId || keep.has(slot.service.channelId))));
      // Even an address that names nothing else settles, so the address is rewritten to what is on screen.
      setWanted([...keep]);
    },
    [plan.channelId],
  );
  useEffect(() => {
    if (!wanted || listing.state.status === 'loading') return;
    setWanted(null);
    if (offline) return;
    const missing = wanted
      .filter((id) => !slots.some((slot) => slot.service.channelId === id))
      .map((id) => services.find((s) => s.channelId === id))
      .filter((s): s is ServiceOption => Boolean(s))
      .map((option) => compareService(option, now));
    if (missing.length === 0) return;
    setSlots((prev) => joined(prev, missing));
    for (const service of missing) read(service);
  }, [wanted, listing.state.status, offline, slots, services, now, read]);

  // Dev fixtures start with services already in compare.
  useEffect(() => {
    if (started.current || !initial?.length || services.length === 0) return;
    started.current = true;
    const picked = initial.map((id) => services.find((s) => s.channelId === id)).filter((s): s is ServiceOption => Boolean(s));
    const made = picked.slice(0, COMPARE_MAX - 1).map((option) => compareService(option, now));
    setSlots((prev) => joined(prev, made));
    for (const service of made) read(service);
  }, [initial, services, now, read]);

  // Quick toggles (design C6): every other service of the same campus and day, in time order, then
  // any service added from another day or campus.
  const toggles = useMemo<CompareToggle[]>(() => {
    const global = isGlobalRunsheetTitle(plan.name);
    const siblings = compareOffers({ channelId: plan.channelId, name: plan.name }, services)
      .filter((s) => s.channelId !== plan.channelId)
      .map((option) => ({ option, service: compareService(option, now) }));
    // Those of a Global event come in their own order (issue 601).
    if (!global) siblings.sort((a, b) => clockMinutes(a.service.time) - clockMinutes(b.service.time));
    const ids = new Set(siblings.map((s) => s.service.channelId));
    const extra = slots
      .filter((slot) => slot.service.channelId !== plan.channelId && !ids.has(slot.service.channelId))
      .map((slot) => ({ option: null as ServiceOption | null, service: slot.service }));
    const all = [...siblings.map((s) => ({ ...s, sibling: !global })), ...extra.map((e) => ({ ...e, sibling: false }))];
    return all.map(({ option, service, sibling }) => {
      const slot = slots.find((s) => s.service.channelId === service.channelId);
      const on = Boolean(slot);
      const blocked = !on && (full || offline || !option);
      return {
        service,
        text: sibling ? compactTime(service.time) : compactName(service, self),
        on,
        state: slot && slot.status !== 'ready' ? slot.status : undefined,
        blocked,
        reason: blocked ? (full ? 'Compare holds 4 services' : 'Needs a connection') : undefined,
        name: on ? 'Remove ' + compareLabel(service) + ' from compare' : 'Compare with ' + compareLabel(service),
      };
    });
  }, [services, slots, plan.channelId, plan.name, now, full, offline, self]);

  const toggle = useCallback(
    (channelId: number) => {
      if (slots.some((slot) => slot.service.channelId === channelId)) {
        remove(channelId);
        return;
      }
      const option = services.find((s) => s.channelId === channelId);
      if (option && !full && !offline) add(option);
    },
    [slots, services, full, offline, add, remove],
  );

  const songTitle = useCallback((id: number) => songs[id] ?? '', [songs]);

  return {
    self,
    slots,
    toggles,
    active,
    full,
    toggle,
    add,
    remove,
    clear,
    restore,
    retry,
    update,
    apply,
    settling: wanted !== null,
    songTitle,
    services,
    listing: listingStatus,
    retryListing: listing.retry,
  };
}
