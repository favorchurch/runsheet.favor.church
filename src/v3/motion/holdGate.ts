/**
 * The hold gate (SPEC 14.2, 14.9). Nothing re-renders under a finger: while a drag or swipe is in
 * progress, or a swiped row is open, incoming updates wait and apply when it ends. While the
 * order is being rearranged, remote text and duration changes still apply, but a change to the
 * order, an insert or a delete waits ("1 update waiting") until Done.
 */
export type HoldReason = 'finger' | 'open-row' | 'reordering';

/** content: text, duration, state. structural: order, insert, delete. */
export type UpdateKind = 'content' | 'structural';

const BLOCKS: Record<HoldReason, readonly UpdateKind[]> = {
  finger: ['content', 'structural'],
  'open-row': ['content', 'structural'],
  reordering: ['structural'],
};

interface Deferred {
  kind: UpdateKind;
  apply: () => void;
}

export interface HoldGate {
  /** Start holding. The returned release is idempotent. */
  hold(reason: HoldReason): () => void;
  /** Run apply now, or queue it in arrival order until nothing blocks its kind. */
  defer(apply: () => void, kind?: UpdateKind): void;
  isHeld(reason?: HoldReason): boolean;
  /** Updates waiting, optionally of one kind (the bar's "1 update waiting"). */
  waiting(kind?: UpdateKind): number;
  /** Called after the queue size changes. Returns an unsubscribe. */
  subscribe(listener: () => void): () => void;
}

export function createHoldGate(): HoldGate {
  const holds: Record<HoldReason, number> = { finger: 0, 'open-row': 0, reordering: 0 };
  let queue: Deferred[] = [];
  const listeners = new Set<() => void>();

  const blocked = (kind: UpdateKind) => (Object.keys(holds) as HoldReason[]).some((r) => holds[r] > 0 && BLOCKS[r].includes(kind));
  const notify = () => listeners.forEach((listener) => listener());

  function flush() {
    const ready = queue.filter((item) => !blocked(item.kind));
    if (ready.length === 0) return;
    queue = queue.filter((item) => blocked(item.kind));
    notify();
    let failure: { error: unknown } | undefined;
    for (const item of ready) {
      try {
        item.apply();
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  }

  return {
    hold(reason) {
      holds[reason] += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds[reason] -= 1;
        flush();
      };
    },
    defer(apply, kind = 'content') {
      if (!blocked(kind)) return apply();
      queue.push({ kind, apply });
      notify();
    },
    isHeld: (reason) => (reason ? holds[reason] > 0 : Object.values(holds).some((n) => n > 0)),
    waiting: (kind) => (kind ? queue.filter((item) => item.kind === kind).length : queue.length),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
