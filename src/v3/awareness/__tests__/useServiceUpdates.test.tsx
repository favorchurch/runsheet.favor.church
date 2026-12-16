/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import type { V3ChangeLogEntry, V3PresenceEntry } from '@/lib/v3/store/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { FLASH_MS, POLL_HIDDEN_MS, POLL_VISIBLE_MS } from '../model';
import type { AwarenessClient } from '../types';
import { useServiceUpdates, type ServiceUpdatesOptions } from '../useServiceUpdates';

const activities = fixturePlan({ canEdit: true }).activities;
const ME = 1;
const PAOLO = 2;

let nextId = 0;
function entry(revision: number, actorPersonId: number, itemId: number | null, summary = 'Detail updated'): V3ChangeLogEntry {
  nextId += 1;
  return {
    id: nextId,
    channelId: 7,
    revision,
    entryIndex: 0,
    actorPersonId,
    actorDisplayName: actorPersonId === ME ? 'Mara Santos' : 'Paolo Reyes',
    changedAt: new Date().toISOString(),
    itemId,
    fieldKey: 'DESCRIPTION',
    beforeValue: null,
    afterValue: null,
    summary,
  };
}

function presence(personId: number, displayName: string, editingItemId: number | null = null): V3PresenceEntry {
  return { channelId: 7, personId, displayName, mode: editingItemId ? 'editing' : 'viewing', editingItemId, lastHeartbeatAt: '', expiresAt: '' };
}

interface FakeStore {
  log: V3ChangeLogEntry[];
  current: number;
  lastSeen: number | null;
  available: boolean;
  failChanges: boolean;
  active: V3PresenceEntry[];
}

function fakeClient(store: FakeStore) {
  const ok = { success: true, available: true } as const;
  const client = {
    heartbeat: jest.fn(async () =>
      store.available ? { ...ok, entry: presence(ME, 'Mara Santos'), activeUsers: store.active } : { success: true, available: false },
    ),
    getAwareness: jest.fn(async (_channelId: number) => ({
      ...ok,
      awareness: {
        channelId: 7,
        currentRevision: store.current,
        activeUsers: [],
        seenMarker:
          store.lastSeen === null
            ? null
            : { channelId: 7, personId: ME, displayName: 'Mara Santos', lastSeenRevision: store.lastSeen, seenAt: '' },
        seenMarkers: [],
        hasUnseenChanges: store.current > (store.lastSeen ?? 0),
      },
    })),
    getChanges: jest.fn(async (_channel: number, since: number, _wanted?: (e: V3ChangeLogEntry) => boolean) =>
      store.failChanges
        ? { success: false, available: true, error: 'down' }
        : { ...ok, currentRevision: store.current, entries: store.log.filter((e) => e.revision > since).reverse() },
    ),
    markSeen: jest.fn(async () => ({ ...ok, seenMarker: null })),
    leave: jest.fn(async () => ({ ...ok, entry: null })),
  } satisfies AwarenessClient;
  return client;
}

function store(over: Partial<FakeStore> = {}): FakeStore {
  return { log: [], current: 0, lastSeen: 0, available: true, failChanges: false, active: [], ...over };
}

function land(s: FakeStore, e: V3ChangeLogEntry) {
  s.log.push(e);
  s.current = Math.max(s.current, e.revision);
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function setup(s: FakeStore, extra: Partial<ServiceUpdatesOptions> = {}) {
  const client = fakeClient(s);
  const onRemoteChange = jest.fn();
  const hook = renderHook((props: Partial<ServiceUpdatesOptions>) =>
    useServiceUpdates({ channelId: 7, activities, client, onRemoteChange, ...extra, ...props }),
  );
  return { client, onRemoteChange, hook };
}

beforeEach(() => {
  jest.useFakeTimers();
  setVisibility('visible');
});

afterEach(() => {
  jest.useRealTimers();
});

describe('opening a service', () => {
  it('marks changes others made since the last visit, not your own', async () => {
    const s = store({ lastSeen: 1 });
    land(s, entry(1, PAOLO, ACT.sermon, 'Seen before'));
    land(s, entry(2, PAOLO, ACT.mc2));
    land(s, entry(3, ME, ACT.sermon, 'My own edit'));
    const { client, hook } = setup(s);
    await flush();
    expect(client.getChanges).toHaveBeenCalledWith(7, 1);
    expect(hook.result.current.available).toBe(true);
    expect(hook.result.current.changes?.items.map((c) => [c.itemId, c.text])).toEqual([[ACT.mc2, 'Detail updated']]);
    // Opening does not tint, toast or reload.
    expect(hook.result.current.flash.size).toBe(0);
    expect(hook.result.current.toast).toBeNull();
  });

  it('lands a change saved between reading awareness and the log, and keeps the history marked', async () => {
    const s = store({ lastSeen: 1 });
    land(s, entry(2, PAOLO, ACT.sermon, 'Before opening'));
    const client = fakeClient(s);
    const read = client.getAwareness.getMockImplementation()!;
    client.getAwareness.mockImplementationOnce(async (channelId: number) => {
      const result = await read(channelId);
      land(s, entry(3, PAOLO, ACT.mc2));
      return result;
    });
    const onRemoteChange = jest.fn();
    const hook = renderHook(() => useServiceUpdates({ channelId: 7, activities, client, onRemoteChange }));
    await flush();
    expect(onRemoteChange).toHaveBeenCalledTimes(1);
    expect(Array.from(hook.result.current.flash)).toEqual([ACT.mc2]);
    expect(hook.result.current.toast).toBe('Paolo Reyes changed MC2.');
    expect(hook.result.current.changes?.items.map((c) => c.itemId).sort()).toEqual([ACT.mc2, ACT.sermon].sort());
    // The next poll starts after it, so nothing lands twice.
    await advance(POLL_VISIBLE_MS);
    expect(client.getChanges).toHaveBeenLastCalledWith(7, 3);
    expect(onRemoteChange).toHaveBeenCalledTimes(1);
  });

  it('does not land your own save made between reading awareness and the log', async () => {
    const s = store({ lastSeen: 1 });
    const client = fakeClient(s);
    const read = client.getAwareness.getMockImplementation()!;
    client.getAwareness.mockImplementationOnce(async (channelId: number) => {
      const result = await read(channelId);
      land(s, entry(3, ME, ACT.mc2));
      return result;
    });
    s.current = 2;
    const onRemoteChange = jest.fn();
    const hook = renderHook(() => useServiceUpdates({ channelId: 7, activities, client, onRemoteChange }));
    await flush();
    expect(onRemoteChange).not.toHaveBeenCalled();
    expect(hook.result.current.flash.size).toBe(0);
    expect(hook.result.current.toast).toBeNull();
    await advance(POLL_VISIBLE_MS);
    expect(client.getChanges).toHaveBeenLastCalledWith(7, 3);
  });

  describe('a change saved after the plan on screen was read', () => {
    const LOADED = '2026-12-13T01:00:00.000Z';
    const before = '2026-12-13T00:30:00.000Z';
    const after = '2026-12-13T01:10:00.000Z';

    it('lands (reload, tint, toast) while older changes stay marks', async () => {
      const s = store({ lastSeen: 1 });
      land(s, { ...entry(2, PAOLO, ACT.sermon, 'Before the plan'), changedAt: before });
      land(s, { ...entry(3, PAOLO, ACT.mc2), changedAt: after });
      const { onRemoteChange, hook } = setup(s, { loadedAt: LOADED });
      await flush();
      expect(onRemoteChange).toHaveBeenCalledTimes(1);
      expect(Array.from(hook.result.current.flash)).toEqual([ACT.mc2]);
      expect(hook.result.current.toast).toBe('Paolo Reyes changed MC2.');
      expect(hook.result.current.changes?.items.map((c) => c.itemId).sort()).toEqual([ACT.mc2, ACT.sermon].sort());
    });

    it('lands on a first ever visit too, marking nothing older', async () => {
      const s = store({ lastSeen: null });
      land(s, { ...entry(2, PAOLO, ACT.sermon, 'Before the plan'), changedAt: before });
      land(s, { ...entry(3, PAOLO, ACT.mc2), changedAt: after });
      const { client, onRemoteChange, hook } = setup(s, { loadedAt: LOADED });
      await flush();
      expect(client.markSeen).toHaveBeenCalledWith({ channelId: 7, revision: 3 });
      // Paging stops at what would land: only changes after the plan or awareness read are wanted.
      const wanted = client.getChanges.mock.calls[0][2] as ((e: V3ChangeLogEntry) => boolean) | undefined;
      expect(wanted?.({ ...entry(3, PAOLO, ACT.mc2), changedAt: after })).toBe(true);
      expect(wanted?.({ ...entry(2, PAOLO, ACT.sermon), changedAt: before })).toBe(false);
      expect(onRemoteChange).toHaveBeenCalledTimes(1);
      expect(hook.result.current.changes?.items.map((c) => c.itemId)).toEqual([ACT.mc2]);
    });

    it('keeps a first visit unmarked until a failed catch-up read is retried and lands', async () => {
      const s = store({ lastSeen: null, failChanges: true });
      land(s, { ...entry(3, PAOLO, ACT.mc2), changedAt: after });
      const { client, onRemoteChange, hook } = setup(s, { loadedAt: LOADED });
      // A written marker is what the next getAwareness reports.
      client.markSeen.mockImplementation(async () => {
        s.lastSeen = s.current;
        return { success: true, available: true, seenMarker: null } as const;
      });
      await flush();
      expect(client.markSeen).not.toHaveBeenCalled();
      expect(onRemoteChange).not.toHaveBeenCalled();
      s.failChanges = false;
      await advance(POLL_HIDDEN_MS * 4);
      expect(onRemoteChange).toHaveBeenCalledTimes(1);
      expect(hook.result.current.toast).toBe('Paolo Reyes changed MC2.');
      expect(client.markSeen).toHaveBeenCalledWith({ channelId: 7, revision: 3 });
    });

    it('only marks when nothing was saved after the plan', async () => {
      const s = store({ lastSeen: 1 });
      land(s, { ...entry(2, PAOLO, ACT.sermon), changedAt: before });
      const { onRemoteChange, hook } = setup(s, { loadedAt: LOADED });
      await flush();
      expect(onRemoteChange).not.toHaveBeenCalled();
      expect(hook.result.current.toast).toBeNull();
      expect(hook.result.current.changes?.items).toHaveLength(1);
    });
  });

  it('sends a later seen marker only after a slow first-visit one finished, so it cannot be overwritten', async () => {
    const s = store({ lastSeen: null });
    land(s, entry(4, PAOLO, ACT.mc2));
    const { client, hook } = setup(s);
    let finishFirst: () => void = () => undefined;
    client.markSeen.mockImplementationOnce(
      () => new Promise((resolve) => (finishFirst = () => resolve({ success: true, available: true, seenMarker: null }))),
    );
    await flush();
    expect(client.markSeen).toHaveBeenCalledTimes(1);
    land(s, entry(5, PAOLO, ACT.sermon));
    await advance(POLL_VISIBLE_MS);
    act(() => hook.result.current.markSeen());
    await flush();
    // The revision-5 write waits for the revision-4 one, so the store ends on 5.
    expect(client.markSeen).toHaveBeenCalledTimes(1);
    await act(async () => finishFirst());
    await flush();
    expect(client.markSeen.mock.calls.map((call) => (call as unknown as [{ revision: number }])[0].revision)).toEqual([4, 5]);
  });

  it('marks nothing on a first ever visit and records it as seen', async () => {
    const s = store({ lastSeen: null });
    land(s, entry(4, PAOLO, ACT.mc2));
    const { client, hook } = setup(s);
    await flush();
    expect(hook.result.current.changes).toBeUndefined();
    expect(client.getChanges).not.toHaveBeenCalled();
    expect(client.markSeen).toHaveBeenCalledWith({ channelId: 7, revision: 4 });
  });

  it('stays unavailable and does not poll when the store is not configured', async () => {
    const s = store({ available: false });
    const { client, hook } = setup(s);
    await flush();
    await advance(POLL_VISIBLE_MS * 3);
    expect(hook.result.current.available).toBe(false);
    expect(client.heartbeat).toHaveBeenCalledTimes(1);
    expect(client.getAwareness).not.toHaveBeenCalled();
  });
});

describe('after a deploy', () => {
  it('stops polling and reports it when this tab is out of date, even when the tab is shown again', async () => {
    resetAppUpdateForTests();
    const { client } = setup(store());
    await flush();
    client.getChanges.mockRejectedValue(Object.assign(new Error('gone'), { name: 'UnrecognizedActionError' }));
    await advance(POLL_VISIBLE_MS);
    expect(isAppOutdated()).toBe(true);
    const calls = client.heartbeat.mock.calls.length;
    await advance(POLL_HIDDEN_MS * 3);
    setVisibility('visible');
    await flush();
    expect(client.heartbeat).toHaveBeenCalledTimes(calls);
    resetAppUpdateForTests();
  });

  it('keeps polling after any other failure', async () => {
    const { client } = setup(store());
    await flush();
    client.getChanges.mockRejectedValueOnce(new Error('network'));
    await advance(POLL_VISIBLE_MS);
    const calls = client.heartbeat.mock.calls.length;
    await advance(POLL_HIDDEN_MS * 3);
    expect(client.heartbeat.mock.calls.length).toBeGreaterThan(calls);
  });
});

describe('a change landing while open', () => {
  it("restarts a row's 1.6 s tint when another change lands on the same row", async () => {
    const s = store();
    const { hook } = setup(s, { pollMs: 1_000 });
    await flush();
    land(s, entry(1, PAOLO, ACT.mc2));
    await advance(1_000);
    land(s, entry(2, PAOLO, ACT.mc2, 'Again'));
    await advance(1_000);
    // The first landing's timer would end the tint here; the second landing replaced it.
    await advance(FLASH_MS - 1_000 + 10);
    expect(Array.from(hook.result.current.flash)).toEqual([ACT.mc2]);
    await advance(1_000);
    expect(hook.result.current.flash.size).toBe(0);
  });

  it('keeps an earlier row tinted for its full 1.6 s when a second change lands on another row', async () => {
    const s = store();
    const { hook } = setup(s, { pollMs: 1_000 });
    await flush();
    land(s, entry(1, PAOLO, ACT.mc2));
    await advance(1_000);
    expect(Array.from(hook.result.current.flash)).toEqual([ACT.mc2]);
    land(s, entry(2, PAOLO, ACT.sermon));
    await advance(1_000);
    expect(Array.from(hook.result.current.flash).sort()).toEqual([ACT.mc2, ACT.sermon].sort());
    // MC2 ends on its own clock, 1.6 s after it landed; the sermon keeps its own tint.
    await advance(FLASH_MS - 1_000 + 10);
    expect(Array.from(hook.result.current.flash)).toEqual([ACT.sermon]);
    await advance(1_000);
    expect(hook.result.current.flash.size).toBe(0);
  });

  it('tints the row once for 1.6 s, toasts who changed what and reloads the plan', async () => {
    const s = store();
    const { client, onRemoteChange, hook } = setup(s);
    await flush();
    land(s, entry(1, PAOLO, ACT.mc2));
    await advance(POLL_VISIBLE_MS);
    expect(client.getChanges).toHaveBeenLastCalledWith(7, 0);
    expect(Array.from(hook.result.current.flash)).toEqual([ACT.mc2]);
    expect(hook.result.current.toast).toBe('Paolo Reyes changed MC2.');
    expect(onRemoteChange).toHaveBeenCalledTimes(1);
    expect(hook.result.current.changes?.items[0]).toMatchObject({ itemId: ACT.mc2, by: 'Paolo Reyes' });

    await advance(FLASH_MS - 10);
    expect(hook.result.current.flash.size).toBe(1);
    await advance(20);
    expect(hook.result.current.flash.size).toBe(0);
    // The dot and line stay after the tint.
    expect(hook.result.current.changes?.items).toHaveLength(1);

    // The next poll asks only for newer changes and lands nothing twice.
    await advance(POLL_VISIBLE_MS);
    expect(client.getChanges).toHaveBeenLastCalledWith(7, 1);
    expect(onRemoteChange).toHaveBeenCalledTimes(1);
  });

  it('does not mark, tint or reload for your own saves', async () => {
    const s = store();
    const { onRemoteChange, hook } = setup(s);
    await flush();
    land(s, entry(1, ME, ACT.mc2));
    await advance(POLL_VISIBLE_MS);
    expect(hook.result.current.changes).toBeUndefined();
    expect(hook.result.current.flash.size).toBe(0);
    expect(hook.result.current.toast).toBeNull();
    expect(onRemoteChange).not.toHaveBeenCalled();
  });

  it('restarts the toast time when the same words land again', async () => {
    const s = store();
    const { hook } = setup(s, { toastMs: 8_000 });
    await flush();
    land(s, entry(1, PAOLO, ACT.mc2));
    await advance(POLL_VISIBLE_MS);
    land(s, entry(2, PAOLO, ACT.mc2));
    await advance(POLL_VISIBLE_MS);
    expect(hook.result.current.toast).toBe('Paolo Reyes changed MC2.');
    // 8 s after the first landing, the second one's toast is still up.
    await advance(3_500);
    expect(hook.result.current.toast).toBe('Paolo Reyes changed MC2.');
    await advance(5_000);
    expect(hook.result.current.toast).toBeNull();
  });

  it('lets the toast go after its time', async () => {
    const s = store();
    const { hook } = setup(s, { toastMs: 3_000 });
    await flush();
    land(s, entry(1, PAOLO, ACT.mc2));
    await advance(POLL_VISIBLE_MS);
    expect(hook.result.current.toast).not.toBeNull();
    await advance(3_000);
    expect(hook.result.current.toast).toBeNull();
  });
});

describe('polling cadence', () => {
  it('backs off while hidden and catches up as soon as the page is visible again', async () => {
    const s = store();
    const { client } = setup(s);
    await flush();
    setVisibility('hidden');
    await advance(POLL_VISIBLE_MS); // the poll already scheduled while visible
    const afterHide = client.getChanges.mock.calls.length;
    await advance(POLL_VISIBLE_MS * 4);
    expect(client.getChanges.mock.calls.length).toBe(afterHide);
    await advance(POLL_HIDDEN_MS);
    expect(client.getChanges.mock.calls.length).toBe(afterHide + 1);

    setVisibility('visible');
    await flush();
    expect(client.getChanges.mock.calls.length).toBe(afterHide + 2);
  });

  it('backs off after failed polls and recovers', async () => {
    const s = store({ failChanges: false });
    const { client } = setup(s);
    await flush();
    s.failChanges = true;
    await advance(POLL_VISIBLE_MS); // fails: next in 10 s
    const failed = client.getChanges.mock.calls.length;
    await advance(POLL_VISIBLE_MS);
    expect(client.getChanges.mock.calls.length).toBe(failed);
    s.failChanges = false;
    await advance(POLL_VISIBLE_MS);
    expect(client.getChanges.mock.calls.length).toBe(failed + 1);
  });

  it('announces the activity being edited in each heartbeat', async () => {
    const s = store();
    const { client, hook } = setup(s);
    await flush();
    expect(client.heartbeat).toHaveBeenLastCalledWith({ channelId: 7, mode: 'viewing', editingItemId: null });
    hook.rerender({ editingItemId: ACT.mc2 });
    await advance(POLL_VISIBLE_MS);
    expect(client.heartbeat).toHaveBeenLastCalledWith({ channelId: 7, mode: 'editing', editingItemId: ACT.mc2 });
  });
});

describe('leaving or switching mid-request', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  }

  it('unmounting while opening sends no seen marker and polls no more', async () => {
    const s = store({ lastSeen: 0 });
    land(s, entry(4, PAOLO, ACT.mc2));
    const client = fakeClient(s);
    const gate = deferred<void>();
    const realAwareness = client.getAwareness.getMockImplementation()!;
    client.getAwareness.mockImplementation(async (id: number) => {
      await gate.promise;
      return realAwareness(id);
    });
    const hook = renderHook(() => useServiceUpdates({ channelId: 7, activities, client }));
    await flush();
    hook.unmount();
    gate.resolve();
    await flush();
    await advance(POLL_HIDDEN_MS);
    expect(client.markSeen).not.toHaveBeenCalled();
    expect(client.getChanges).not.toHaveBeenCalled();
    expect(client.leave).toHaveBeenCalledWith(7);
  });

  it('switching service while opening keeps only the new service\'s marks and revision', async () => {
    const s = store({ lastSeen: 0 });
    land(s, entry(4, PAOLO, ACT.mc2));
    const client = fakeClient(s);
    const gate = deferred<void>();
    const realChanges = client.getChanges.getMockImplementation()!;
    client.getChanges.mockImplementation(async (channel: number, since: number) => {
      if (channel === 7) await gate.promise;
      return channel === 7 ? realChanges(channel, since) : { success: true, available: true, currentRevision: 4, entries: [] };
    });
    const hook = renderHook((props: { channelId: number }) => useServiceUpdates({ channelId: props.channelId, activities, client }), {
      initialProps: { channelId: 7 },
    });
    await flush();
    hook.rerender({ channelId: 8 });
    // Leaving 7 before it finished opening records no seen marker for it.
    expect(client.markSeen).not.toHaveBeenCalled();
    await flush();
    gate.resolve();
    await flush();
    expect(hook.result.current.changes).toBeUndefined();
    hook.unmount();
    expect(client.markSeen).toHaveBeenLastCalledWith({ channelId: 8, revision: 4 });
    expect(client.markSeen).not.toHaveBeenCalledWith(expect.objectContaining({ channelId: 7 }));
  });
});

describe('presence', () => {
  it('lists other people and what they are editing', async () => {
    const s = store({ active: [presence(ME, 'Mara Santos'), presence(PAOLO, 'Paolo Reyes', ACT.sermon), presence(3, 'Hannah Lim')] });
    const { hook } = setup(s);
    await flush();
    expect(hook.result.current.others.map((p) => p.displayName)).toEqual(['Paolo Reyes', 'Hannah Lim']);
    expect(hook.result.current.editing).toEqual({ [ACT.sermon]: 'Paolo Reyes' });
  });
});

describe('clearing marks', () => {
  it('Mark as seen clears the marks and moves the seen marker to the latest revision', async () => {
    const s = store({ lastSeen: 0 });
    land(s, entry(1, PAOLO, ACT.mc2));
    const { client, hook } = setup(s);
    await flush();
    land(s, entry(2, PAOLO, ACT.sermon));
    await advance(POLL_VISIBLE_MS);
    expect(hook.result.current.changes?.items).toHaveLength(2);
    act(() => hook.result.current.changes?.onMarkSeen?.());
    expect(hook.result.current.changes).toBeUndefined();
    expect(client.markSeen).toHaveBeenLastCalledWith({ channelId: 7, revision: 2 });
  });

  it('leaving the service marks everything seen and drops presence', async () => {
    const s = store({ lastSeen: 0 });
    land(s, entry(3, PAOLO, ACT.mc2));
    const { client, hook } = setup(s);
    await flush();
    hook.unmount();
    expect(client.markSeen).toHaveBeenLastCalledWith({ channelId: 7, revision: 3 });
    expect(client.leave).toHaveBeenCalledWith(7);
    const calls = client.getChanges.mock.calls.length;
    await advance(POLL_HIDDEN_MS);
    expect(client.getChanges.mock.calls.length).toBe(calls);
  });

  it('closing the tab also counts as leaving, once', async () => {
    const s = store();
    const { client, hook } = setup(s);
    await flush();
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    hook.unmount();
    expect(client.leave).toHaveBeenCalledTimes(1);
  });
});
