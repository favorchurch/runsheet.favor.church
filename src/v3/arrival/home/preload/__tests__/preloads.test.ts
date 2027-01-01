/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { ReadableStream } from 'node:stream/web';
import { TextDecoder, TextEncoder } from 'node:util';
import { createElement, type ReactNode } from 'react';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { rosterReadAt } from '@/lib/v3/plan/rosterAge';
import { forgetLoadedAheadForTests, wasLoadedAhead } from '@/v3/workspace/loadedAhead';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';

/*
 * Home's preloads against the installed Next: its real router state, prefetch cache, queue and flight reader.
 * Only the server's answers are made up. A Next upgrade that moves what preloads.ts reads fails here.
 */
jest.mock('react-server-dom-webpack/client', () => {
  (globalThis as any).__webpack_require__ = { u: () => '' };
  return jest.requireActual('next/dist/compiled/react-server-dom-webpack/client.browser');
});
let mockStore: OfflineStore;
jest.mock('@/v3/offline/store', () => ({ ...jest.requireActual('@/v3/offline/store'), getOfflineStore: async () => mockStore }));
jest.mock('@/v3/offline/OfflineSupport', () => ({ whenDeviceClaimed: async () => undefined }));

Object.assign(globalThis, { ReadableStream, TextDecoder, TextEncoder });
// As next.config.js, which the build writes into the router.
process.env.__NEXT_CLIENT_ROUTER_DYNAMIC_STALETIME = '120';
process.env.__NEXT_CLIENT_ROUTER_STATIC_STALETIME = '120';
/* eslint-disable @typescript-eslint/no-var-requires */
const { AppRouterContext } = require('next/dist/shared/lib/app-router-context.shared-runtime');
const { createMutableActionQueue, publicAppRouterInstance } = require('next/dist/client/components/app-router-instance');
const { getOrCreatePrefetchCacheEntry } = require('next/dist/client/components/router-reducer/prefetch-cache-utils');
const { usePreloadedRunsheets } = require('../usePreloadedRunsheets') as typeof import('../usePreloadedRunsheets');
const { dropPreloads, FIRST_ANSWER_MS, isPreloaded, PRELOAD_MS } = require('../preloads') as typeof import('../preloads');
/* eslint-enable @typescript-eslint/no-var-requires */

const RINA = { personId: 4021, accessStamp: 'rina' };
const address = (id: number) => `/services/${id}?from=home`;
const day = (...ids: (number | null)[]): HomeDay => ({
  state: 'ready',
  date: '2026-12-20',
  heading: 'Sunday, Dec 20',
  meta: [],
  cards: ids.map((id) => ({ id: id ?? 1, heading: '', meta: '', serving: null, rundown: { state: 'empty' }, href: id === null ? null : address(id) })),
});

const queue = createMutableActionQueue({ tree: ['', {}], prefetchCache: new Map(), nextUrl: null, canonicalUrl: '/' }, null);
const freshMemory = () => {
  queue.state = { ...queue.state, prefetchCache: new Map() };
};

interface Asked {
  id: number;
  init: RequestInit;
  send: (rows: string) => void;
  end: () => void;
  fail: () => void;
  close: () => void;
}
let asked: Asked[] = [];
/** The first thing the page's answer says: its shape, with the runsheet itself still on its way as $1. */
const SHAPE = '0:{"b":"","f":[["children",["services",{}],["services","$L1",{},null,false],null,false]],"S":false}\n';
const runsheet = (stamp = 'rina') => `1:["$","div",null,{"stamp":"${stamp}","children":["$","p",null,{"plan":"$@2"}]}]\n2:{"activities":[1,2,3]}\n`;

const settle = () => act(async () => {
  for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
});
async function answer(index: number, rows = SHAPE + runsheet()) {
  asked[index].send(rows);
  asked[index].end();
  await settle();
}
const ids = () => asked.map((a) => a.id);

/** A tap on the card, as Next's navigation looks for what it holds: true when it needs no new read. */
async function tapIsHeld(id: number): Promise<boolean> {
  const before = asked.length;
  const entry = getOrCreatePrefetchCacheEntry({ url: new URL(address(id), window.location.href), nextUrl: null, tree: queue.state.tree, prefetchCache: queue.state.prefetchCache });
  await settle();
  if (asked.length > before) return false;
  return !entry.aliased && typeof (await entry.data).flightData !== 'string';
}

let online = true;
let visibility: DocumentVisibilityState = 'visible';
beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-12-20T02:00:00Z'), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  freshMemory();
  asked = [];
  online = true;
  visibility = 'visible';
  jest.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
  jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockStore = new OfflineStore(createMemoryArea());
  await mockStore.ensureIdentity(RINA.personId);
  global.fetch = jest.fn((url: URL, init: RequestInit) => {
    const at = new URL(String(url));
    return new Promise((resolve, reject) => {
      let stream!: ReadableStreamDefaultController;
      const body = new ReadableStream({ start: (controller) => { stream = controller as never; } });
      const response = { ok: true, status: 200, redirected: false, url: at.href, body, headers: new Headers({ 'content-type': 'text/x-component' }) };
      let open = false;
      let over = false;
      const begin = () => { if (!open) resolve(response); open = true; };
      const fail = () => {
        over = true;
        if (open) stream.error(new Error('cut off'));
        else reject(new TypeError('Failed to fetch'));
      };
      asked.push({
        id: Number(at.pathname.split('/').pop()),
        init,
        send: (rows) => { begin(); stream.enqueue(new TextEncoder().encode(rows) as never); },
        end: () => { begin(); over = true; stream.close(); },
        fail,
        close: () => { if (!over) fail(); },
      });
    });
  }) as never;
});
afterEach(async () => {
  dropPreloads();
  // Next loads five at a time over all of these tests: an answer left open would hold its place.
  for (const a of asked) a.close();
  await settle();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const open = (shown: HomeDay | null, viewer: typeof RINA | null = RINA) =>
  renderHook(({ day: d, viewer: v }: { day: HomeDay | null; viewer: typeof RINA | null }) => usePreloadedRunsheets(d, v), {
    initialProps: { day: shown, viewer },
    wrapper: ({ children }: { children: ReactNode }) => createElement(AppRouterContext.Provider, { value: publicAppRouterInstance }, children),
  });

describe('loading the runsheets of the day ahead', () => {
  it('asks for each card’s exact address in full, one at a time and in order, and a tap needs no new read', async () => {
    open(day(41, null, 42, 43));
    await settle();
    expect(ids()).toEqual([41]);
    expect(String(jest.mocked(global.fetch).mock.calls[0][0])).toContain('/services/41?from=home');
    // Without this header Next's server renders the whole page, not only up to its loading state.
    expect(Object.keys(asked[0].init.headers as object).map((name) => name.toLowerCase())).not.toContain('next-router-prefetch');

    // The shape is there, the runsheet is not: the next one still waits.
    asked[0].send(SHAPE);
    await settle();
    expect(ids()).toEqual([41]);
    asked[0].send(runsheet());
    asked[0].end();
    await settle();
    expect(ids()).toEqual([41, 42]);
    await answer(1);
    await answer(2);
    expect(ids()).toEqual([41, 42, 43]);
    for (const id of [41, 42, 43]) expect(await tapIsHeld(id)).toBe(true);
  });

  it('does not ask again for what is held, and does after two minutes, however often it was opened', async () => {
    const first = open(day(41));
    await settle();
    await answer(0);
    first.rerender({ day: null, viewer: RINA });
    jest.setSystemTime(Date.now() + 100_000);
    expect(await tapIsHeld(41)).toBe(true);
    first.rerender({ day: day(41), viewer: RINA });
    await settle();
    expect(ids()).toEqual([41]);

    // Next alone would hold it for two minutes from that tap.
    first.rerender({ day: null, viewer: RINA });
    jest.setSystemTime(Date.now() + 30_000);
    expect(isPreloaded(address(41))).toBe(false);
    first.rerender({ day: day(41), viewer: RINA });
    await settle();
    expect(ids()).toEqual([41, 41]);
  });

  it('lets go of each one two minutes after its read, also while Home stays open', async () => {
    const timers = jest.spyOn(globalThis, 'setTimeout');
    open(day(41));
    await settle();
    await answer(0);
    const [expire] = timers.mock.calls.find(([, ms]) => ms === PRELOAD_MS)!;
    (expire as () => void)();
    expect(queue.state.prefetchCache.size).toBe(0);
  });

  it('is read again after an own save or a refresh, which empty Next’s memory', async () => {
    const view = open(day(41));
    await settle();
    await answer(0);
    freshMemory();
    expect(isPreloaded(address(41))).toBe(false);
    view.rerender({ day: day(41), viewer: RINA });
    await settle();
    expect(ids()).toEqual([41, 41]);
  });

  it.each([
    ['there is no fresh day', () => open(null)],
    ['nobody is confirmed', () => open(day(41), null)],
    ['offline', () => { online = false; return open(day(41)); }],
    ['the tab is hidden', () => { visibility = 'hidden'; return open(day(41)); }],
    ['the person saves data', () => {
      Object.defineProperty(window.navigator, 'connection', { configurable: true, value: { saveData: true } });
      return open(day(41));
    }],
  ])('asks for nothing when %s', async (_when, start) => {
    try {
      start();
      await settle();
      expect(asked).toEqual([]);
    } finally {
      delete (window.navigator as { connection?: unknown }).connection;
    }
  });

  it('starts no other once Home is left', async () => {
    const view = open(day(41, 42));
    await settle();
    view.rerender({ day: null, viewer: RINA });
    await answer(0);
    expect(ids()).toEqual([41]);
    expect(await tapIsHeld(41)).toBe(true);
  });
});

describe('a preload that did not bring the runsheet', () => {
  it.each<[string, (a: Asked) => void]>([
    ['the network failed', (a) => a.fail()],
    ['it was cut off half way', (a) => { a.send(SHAPE); setTimeout(a.fail, 0); }],
    ['the page threw', (a) => { a.send(SHAPE + '1:E{"digest":"x","message":"m","stack":[],"env":"Server"}\n'); a.end(); }],
    ['the runsheet could not be read, or was refused', (a) => { a.send(SHAPE + '1:["$","div",null,{"children":"Could not load"}]\n'); a.end(); }],
    ['its roster or preacher notes could not be read', (a) => { a.send(SHAPE + runsheet().replace('"activities"', '"readIncomplete":true,"activities"')); a.end(); }],
    ['it was answered for someone else', (a) => { a.send(SHAPE + runsheet('bea')); a.end(); }],
  ])('is not kept when %s, so the tap reads as before', async (_what, end) => {
    open(day(41, 42));
    await settle();
    end(asked[0]);
    await settle();
    expect(isPreloaded(address(41))).toBe(false);
    // The next one goes on.
    expect(ids()).toEqual([41, 42]);
    expect(await tapIsHeld(41)).toBe(false);
  });
});

describe('a preload whose answer has not begun', () => {
  it('is not what a tap gets, which reads for itself', async () => {
    open(day(41));
    await settle();
    expect(ids()).toEqual([41]);
    expect(isPreloaded(address(41))).toBe(false);
    void getOrCreatePrefetchCacheEntry({ url: new URL(address(41), window.location.href), nextUrl: null, tree: queue.state.tree, prefetchCache: queue.state.prefetchCache });
    await settle();
    expect(ids()).toEqual([41, 41]);
  });

  it('is given up after two seconds, and the next one goes on', async () => {
    const timers = jest.spyOn(globalThis, 'setTimeout');
    open(day(41, 42));
    await settle();
    const [late] = timers.mock.calls.find(([, ms]) => ms === FIRST_ANSWER_MS)!;
    (late as () => void)();
    await settle();
    expect(ids()).toEqual([41, 42]);
    await answer(0);
    expect(isPreloaded(address(41))).toBe(false);
  });

  it('is set aside too when its answer begins while the tab is left', async () => {
    open(day(41));
    await settle();
    window.dispatchEvent(new Event('blur'));
    await answer(0);
    expect(isPreloaded(address(41))).toBe(false);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await settle();
    expect(await tapIsHeld(41)).toBe(true);
    expect(ids()).toEqual([41]);
  });
});

it('notes when the plan came, on the very object that the page is opened with', async () => {
  open(day(41));
  await settle();
  const askedAt = Date.now();
  await answer(0, SHAPE + runsheet().replace('"activities"', '"rosterAgeMs":5000,"activities"'));
  jest.setSystemTime(askedAt + 90_000);
  const entry = [...queue.state.prefetchCache.values()][0] as any;
  const seen = new Set<object>();
  const plans: any[] = [];
  const look = async (value: any): Promise<void> => {
    if (typeof value !== 'object' || value === null || seen.has(value)) return;
    seen.add(value);
    if (typeof value.then === 'function') return look(await value);
    if (value.$$typeof === Symbol.for('react.lazy')) return look(value._init(value._payload));
    if (value.rosterAgeMs !== undefined) plans.push(value);
    for (const key of Object.keys(value)) await look(value[key]);
  };
  await look((await entry.data).flightData);
  expect(plans).toHaveLength(1);
  expect(rosterReadAt(plans[0])).toBe(askedAt - 5000);
});

it('says which runsheets it loaded ahead, so that opening one checks the access again', async () => {
  forgetLoadedAheadForTests();
  open(day(41));
  await settle();
  await answer(0);
  expect(wasLoadedAhead(41)).toBe(true);
  expect(wasLoadedAhead(42)).toBe(false);
});

describe('someone else at the same browser', () => {
  async function held() {
    const view = open(day(41));
    await settle();
    await answer(0);
    expect(isPreloaded(address(41))).toBe(true);
    return view;
  }
  const event = (name: string) => act(async () => { window.dispatchEvent(new Event(name)); });

  it('holds nothing while the tab is left, and gives it back to the same person without a new read', async () => {
    await held();
    window.dispatchEvent(new Event('blur'));
    expect(isPreloaded(address(41))).toBe(false);
    await event('focus');
    await settle();
    expect(await tapIsHeld(41)).toBe(true);
    expect(ids()).toEqual([41]);
  });

  it.each(['focus', 'pageshow', 'visibilitychange'])('is never shown the first person’s after a sign-in from another tab (%s)', async (name) => {
    await held();
    await mockStore.ensureIdentity(5150);
    (name === 'visibilitychange' ? document : window).dispatchEvent(new Event(name));
    // Gone before the browser can take a tap, not only once the device has answered.
    expect(isPreloaded(address(41))).toBe(false);
    await settle();
    expect(isPreloaded(address(41))).toBe(false);
    expect(await tapIsHeld(41)).toBe(false);
  });

  it('nor after a sign-out from another tab, nor where the device cannot tell', async () => {
    await held();
    await mockStore.clear();
    await event('focus');
    await settle();
    expect(isPreloaded(address(41))).toBe(false);

    dropPreloads();
    freshMemory();
    asked = [];
    mockStore = new OfflineStore(createMemoryArea(), false);
    await mockStore.ensureIdentity(RINA.personId);
    await held();
    await event('focus');
    await settle();
    expect(isPreloaded(address(41))).toBe(false);
  });

  it('drops everything once this load’s access is no longer certain', async () => {
    const view = await held();
    view.rerender({ day: null, viewer: null });
    expect(queue.state.prefetchCache.size).toBe(0);
  });

  it('does not bring back what an own save made old while the tab was left', async () => {
    await held();
    window.dispatchEvent(new Event('blur'));
    freshMemory();
    await event('focus');
    await settle();
    expect(isPreloaded(address(41))).toBe(false);
  });
});
