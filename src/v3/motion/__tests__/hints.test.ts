import { createHintStore, HINT_STORAGE_KEY, HINT_TIPS, planHint, scheduleHint, type HintEnvironment } from '../hints';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: jest.fn((key: string) => data[key] ?? null),
    setItem: jest.fn((key: string, value: string) => {
      data[key] = value;
    }),
  };
}

describe('hint storage (SPEC 14.8: once per person and context)', () => {
  it('shows a hint once, then never again', () => {
    const store = createHintStore({ storage: memoryStorage() });
    expect(store.hasSeen('assignments')).toBe(false);
    expect(store.claim('assignments')).toBe(true);
    expect(store.claim('assignments')).toBe(false);
    expect(store.hasSeen('assignments')).toBe(true);
  });

  it('keeps contexts separate', () => {
    const store = createHintStore({ storage: memoryStorage() });
    expect(store.claim('assignments')).toBe(true);
    expect(store.hasSeen('activities')).toBe(false);
    expect(store.claim('activities')).toBe(true);
  });

  it('persists across store instances sharing storage, writing once', () => {
    const storage = memoryStorage();
    createHintStore({ storage }).claim('activities');
    createHintStore({ storage }).claim('activities');
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.data[HINT_STORAGE_KEY])).toEqual({ activities: true });
    expect(createHintStore({ storage }).claim('activities')).toBe(false);
  });

  it('keeps one person\'s hints apart from another\'s', () => {
    const storage = memoryStorage();
    expect(createHintStore({ storage, personId: 'p1' }).claim('assignments')).toBe(true);
    expect(createHintStore({ storage, personId: 'p2' }).claim('assignments')).toBe(true);
    expect(createHintStore({ storage, personId: 'p1' }).claim('assignments')).toBe(false);
  });

  it('merges with what another tab already stored', () => {
    const storage = memoryStorage({ [HINT_STORAGE_KEY]: JSON.stringify({ assignments: true }) });
    const store = createHintStore({ storage });
    expect(store.claim('assignments')).toBe(false);
    expect(store.claim('activities')).toBe(true);
    expect(JSON.parse(storage.data[HINT_STORAGE_KEY])).toEqual({ assignments: true, activities: true });
  });

  it.each(['not json', '[]', 'null', '"x"', '{"assignments":"yes"}'])('treats unreadable storage %s as unseen without throwing', (raw) => {
    const store = createHintStore({ storage: memoryStorage({ [HINT_STORAGE_KEY]: raw }) });
    expect(store.hasSeen('assignments')).toBe(false);
    expect(store.claim('assignments')).toBe(true);
  });

  it('still shows once per session when storage throws', () => {
    const storage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const store = createHintStore({ storage });
    expect(store.claim('activities')).toBe(true);
    expect(store.claim('activities')).toBe(false);
  });

  it('works without any storage', () => {
    const store = createHintStore();
    expect(store.claim('assignments')).toBe(true);
    expect(store.claim('assignments')).toBe(false);
  });

  it('reset shows the hints again', () => {
    const storage = memoryStorage();
    const store = createHintStore({ storage });
    store.claim('assignments');
    store.reset();
    expect(store.hasSeen('assignments')).toBe(false);
    expect(store.claim('assignments')).toBe(true);
  });
});

describe('hint plan (SPEC 14.8)', () => {
  const ready: HintEnvironment = {
    context: 'activities',
    touchLayout: true,
    overlayOpen: false,
    reordering: false,
    serviceRunning: false,
    roleHasGesture: true,
    hasEligibleRow: true,
    mode: 'expressive',
  };

  it('shows the tip and peeks a row when everything allows', () => {
    expect(planHint(ready)).toEqual({ tip: true, peek: true });
  });

  it('under reduced motion shows the tip line only', () => {
    expect(planHint({ ...ready, mode: 'reduced' })).toEqual({ tip: true, peek: false });
  });

  it.each([
    ['a desktop layout', { touchLayout: false }],
    ['a sheet or editor open', { overlayOpen: true }],
    ['reordering', { reordering: true }],
    ['a running service', { serviceRunning: true }],
    ['calm mode', { mode: 'calm' as const }],
    ['a role without the gesture', { roleHasGesture: false }],
    ['no eligible row', { hasEligibleRow: false }],
  ])('shows nothing for %s', (_label, change) => {
    expect(planHint({ ...ready, ...change })).toBeNull();
  });

  it('carries the two tip lines', () => {
    expect(HINT_TIPS.assignments).toBe('Swipe right to accept. Swipe left to decline.');
    expect(HINT_TIPS.activities).toBe('Swipe a row for Edit, Duplicate and Delete. Hold a row to reorder.');
  });
});

describe('scheduleHint (SPEC 14.8: 0.7 s after arriving, claimed when shown)', () => {
  const ready: HintEnvironment = {
    context: 'assignments',
    touchLayout: true,
    overlayOpen: false,
    reordering: false,
    serviceRunning: false,
    roleHasGesture: true,
    hasEligibleRow: true,
    mode: 'expressive',
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows nothing before 700 ms, then shows once and claims it', () => {
    const store = createHintStore({ storage: memoryStorage() });
    const show = jest.fn();
    scheduleHint({ store, getEnvironment: () => ready, show });
    jest.advanceTimersByTime(699);
    expect(show).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith({ tip: true, peek: true }, 'assignments');
    expect(store.hasSeen('assignments')).toBe(true);
  });

  it('does not show a second time for the same person', () => {
    const storage = memoryStorage();
    const show = jest.fn();
    scheduleHint({ store: createHintStore({ storage }), getEnvironment: () => ready, show });
    jest.advanceTimersByTime(700);
    scheduleHint({ store: createHintStore({ storage }), getEnvironment: () => ready, show });
    jest.advanceTimersByTime(700);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('does not use up the hint when it was not allowed to show', () => {
    const store = createHintStore({ storage: memoryStorage() });
    const show = jest.fn();
    scheduleHint({ store, getEnvironment: () => ({ ...ready, touchLayout: false }), show });
    jest.advanceTimersByTime(1000);
    expect(show).not.toHaveBeenCalled();
    expect(store.hasSeen('assignments')).toBe(false);
  });

  it('rechecks when the delay ends: a sheet that opened meanwhile stops it without claiming', () => {
    const store = createHintStore({ storage: memoryStorage() });
    const show = jest.fn();
    let overlayOpen = false;
    scheduleHint({ store, getEnvironment: () => ({ ...ready, overlayOpen }), show });
    overlayOpen = true;
    jest.advanceTimersByTime(700);
    expect(show).not.toHaveBeenCalled();
    expect(store.hasSeen('assignments')).toBe(false);
  });

  it('stops when the screen changes context during the delay', () => {
    const store = createHintStore({ storage: memoryStorage() });
    const show = jest.fn();
    let context: HintEnvironment['context'] = 'assignments';
    scheduleHint({ store, getEnvironment: () => ({ ...ready, context }), show });
    context = 'activities';
    jest.advanceTimersByTime(700);
    expect(show).not.toHaveBeenCalled();
  });

  it('cancel stops it', () => {
    const store = createHintStore({ storage: memoryStorage() });
    const show = jest.fn();
    const cancel = scheduleHint({ store, getEnvironment: () => ready, show });
    cancel();
    jest.advanceTimersByTime(1000);
    expect(show).not.toHaveBeenCalled();
    expect(store.hasSeen('assignments')).toBe(false);
  });

  it('under reduced motion shows the tip line only', () => {
    const show = jest.fn();
    scheduleHint({ store: createHintStore({ storage: memoryStorage() }), getEnvironment: () => ({ ...ready, mode: 'reduced' }), show });
    jest.advanceTimersByTime(700);
    expect(show).toHaveBeenCalledWith({ tip: true, peek: false }, 'assignments');
  });
});
