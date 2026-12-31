'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { MoveDirection, PlanActivity } from '@/lib/v3/plan/types';
import { historyShortcut, isPageTarget } from '@/v3/bulk/history/keys';
import type { MotionApi } from '@/v3/motion';
import type { ItemReorder } from './ActivityItem';
import {
  MOVE_CANCELLED,
  REORDER_OFF,
  REORDER_ON,
  moveTo,
  movedMessage,
  orderKey,
  previewMove,
  undoneMessage,
  type TimeChange,
} from './reorder';
import { ROW_SELECTOR, clearRowStyles, poseDrag, rowId, settleLifted, startDrag, type DragSession, type DragStart, type DropInfo } from './reorderDrag';
import { rowFlipKey, type MarkOptions } from './useRowMotion';

/**
 * Reordering state (SPEC 14.5, 14.9, 14.11; runsheet 542). Every move joins the runsheet's draft, so the
 * rows handed in already stand in the order on screen. Nothing is sent from here: the state's Save does it.
 */

export interface MoveRecord {
  id: number;
  from: number;
  to: number;
}

/** A move still standing, with the activities it passed, in order. */
export interface SavedMove {
  id: number;
  direction: MoveDirection;
  passed: number[];
  service: number | undefined;
}

interface Drag {
  id: number;
  /** Position in the whole order, not only the rows on screen. */
  from: number;
  to: number;
  over: boolean;
  changes: ReadonlyMap<number, TimeChange>;
  /** Start times (minutes) the rows would have at the current slot. */
  times: ReadonlyMap<number, number>;
}

interface PendingDrag {
  start: DragStart;
  id: number;
  grab: number;
}

export interface UseReorderParams {
  /** Reordering is offered: a planner with editing on, in the timeline. */
  enabled: boolean;
  rows: PlanActivity[];
  serviceStartMinutes: number;
  listRef: RefObject<HTMLUListElement | null>;
  headerRef: RefObject<HTMLElement | null>;
  rowRefs: RefObject<Map<number, HTMLButtonElement>>;
  /** The row motion's snapshot, taken just before the rows change. */
  markRows: (options?: MarkOptions) => void;
  motion: MotionApi;
  /** 900 and up. */
  wide: boolean;
  /** The width is known: it is not until the browser has been read (after the first paint when hydrating). */
  widthKnown: boolean;
  announce: (message: string) => void;
  /** Close any swiped row before the state begins. */
  closeSwipe: () => void;
  /**
   * Open in the reordering state (fixtures): a row selected, moves already made (the plan passed is the order
   * after them) with the "Was" marks they left, or a row held in the air.
   */
  initial?: {
    selected?: number;
    moved?: MoveRecord[];
    was?: ReadonlyMap<number, TimeChange>;
    carry?: { id: number; to: number; below?: number; over?: boolean };
  };
  /** A label for the row in messages and failures. */
  label: (activity: PlanActivity) => string;
  /** The service on screen: a move made on another one is not reported. */
  serviceKey?: number;
  /** The state ended: the moves still standing, in the order they were made. */
  onMoved?: (moves: SavedMove[]) => void;
  /**
   * The runsheet's draft. `move` puts a row directly under `after` (null: the top) and says whether it did.
   * `leave` ends the state by asking first. The moves reach `onMoved` only when the state ends with them saved.
   */
  draft: { move: (id: number, after: number | null) => boolean; leave: () => void };
}

export type PlanVerdict = 'apply' | 'hold';

export function useReorder(params: UseReorderParams) {
  const { enabled, rows, widthKnown } = params;
  const [active, setActive] = useState(Boolean(params.initial));
  const [selectedId, setSelectedId] = useState<number | null>(params.initial?.selected ?? null);
  const [moves, setMoves] = useState<MoveRecord[]>(params.initial?.moved ?? []);
  const [was, setWas] = useState<ReadonlyMap<number, TimeChange>>(params.initial?.was ?? new Map());
  const [drag, setDrag] = useState<Drag | null>(() => {
    const carry = params.initial?.carry;
    if (!carry) return null;
    const from = params.rows.findIndex((row) => row.id === carry.id);
    if (from < 0) return null;
    const to = carry.over ? from : carry.to;
    const preview = previewMove(params.rows, from, to, params.serviceStartMinutes);
    return { id: carry.id, from, to, over: Boolean(carry.over), changes: preview.changes, times: new Map(preview.order.map((row) => [row.id, row.plannedStartMinutes])) };
  });
  const selectedIdRef = useRef<number | null>(null);
  const [dragTick, setDragTick] = useState(0);
  const [settleTick, setSettleTick] = useState(0);

  const p = useRef(params);
  p.current = params;
  selectedIdRef.current = selectedId;
  const session = useRef<DragSession | null>(null);
  const request = useRef<PendingDrag | null>(null);
  const settle = useRef<{ id: number; visualTop: number; velocity: number; scale: number } | null>(null);
  /** The moves made in the state and not taken back by its Undo. */
  const standing = useRef<SavedMove[]>([]);
  const focusAfter = useRef<number | null>(null);
  /** Ends the wait for a finger that lifts between the hold and the drag. */
  const releaseWatch = useRef<(() => void) | null>(null);

  const ids = useMemo(() => rows.map((row) => row.id), [rows]);
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;

  /** Puts a move into the draft, which puts it on screen. */
  const commit = useCallback(
    (id: number, from: number, to: number, kind: 'move' | 'undo') => {
      const current = p.current;
      const before = idsRef.current.map((rowKey) => byIdRef.current.get(rowKey)).filter((row): row is PlanActivity => row !== undefined);
      const preview = previewMove(before, from, to, current.serviceStartMinutes);
      const nextIds = moveTo(idsRef.current, from, to);
      if (!current.draft.move(id, to > 0 ? nextIds[to - 1] : null)) return;
      const passed = to > from ? idsRef.current.slice(from + 1, to + 1) : idsRef.current.slice(to, from).reverse();
      idsRef.current = nextIds;
      setWas(preview.changes);
      setSelectedId(id);
      setMoves((list) => (kind === 'move' ? [...list, { id, from, to }] : list.slice(0, -1)));
      const moved = preview.order[to];
      const total = preview.order.length;
      const title = moved ? current.label(moved) : 'Activity';
      current.announce(kind === 'move' ? movedMessage(title, to + 1, total, moved?.plannedStartMinutes ?? 0) : undoneMessage(title, to + 1, total, moved?.plannedStartMinutes ?? 0));
      // Kept for the history of the Save.
      if (kind === 'undo') standing.current.pop();
      else if (passed.length > 0) standing.current.push({ id, direction: to > from ? 'down' : 'up', passed, service: current.serviceKey });
    },
    [],
  );

  const indexOf = (id: number) => idsRef.current.indexOf(id);

  const moveBy = useCallback(
    (id: number, delta: -1 | 1) => {
      const from = indexOf(id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= idsRef.current.length) return;
      focusAfter.current = id;
      commit(id, from, to, 'move');
    },
    [commit],
  );

  const moveSelected = useCallback(
    (direction: MoveDirection) => {
      if (selectedId !== null) moveBy(selectedId, direction === 'up' ? -1 : 1);
    },
    [moveBy, selectedId],
  );

  const undo = useCallback(() => {
    const last = moves[moves.length - 1];
    if (!last) return;
    // The moved row is back where it was before: the inverse of its last move, in the order on screen.
    const from = indexOf(last.id);
    if (from < 0) return;
    focusAfter.current = last.id;
    commit(last.id, from, last.from, 'undo');
  }, [commit, moves]);

  // ---- entering and leaving ------------------------------------------------------------------

  const start = useCallback(
    (select?: number, animate = true) => {
      const current = p.current;
      if (!current.enabled || active) return;
      current.closeSwipe();
      if (animate) current.markRows();
      standing.current = [];
      setActive(true);
      setSelectedId(select ?? null);
      setMoves([]);
      setWas(new Map());
      current.announce(REORDER_ON);
    },
    [active],
  );

  const finish = useCallback(
    /** `saved`: a draft's moves are stored now (a draft ended any other way leaves nothing to take back). */
    (announce = true, saved = false) => {
      if (!active) return;
      const current = p.current;
      const keep = selectedIdRef.current;
      releaseWatch.current?.();
      session.current?.end();
      session.current = null;
      if (current.listRef.current) clearRowStyles(current.listRef.current);
      current.markRows();
      setActive(false);
      setSelectedId(null);
      setDrag(null);
      setWas(new Map());
      setMoves([]);
      if (announce) current.announce(REORDER_OFF);
      const moved = standing.current;
      standing.current = [];
      current.onMoved?.(saved ? moved.filter((move) => move.service === current.serviceKey) : []);
      // The bar's Done goes with the state: focus stays with the row the planner was on.
      if (keep !== null) current.rowRefs.current?.get(keep)?.focus({ preventScroll: true });
    },
    [active],
  );

  // The state is about one service's rows: another one on screen ends it, and nothing of it is reported.
  const serviceRef = useRef(params.serviceKey);
  useEffect(() => {
    if (serviceRef.current === params.serviceKey) return;
    serviceRef.current = params.serviceKey;
    if (active) finish(false);
  }, [params.serviceKey, active, finish]);

  // Editing turned off, Bulk edit, or no rights any more: the state ends with it.
  useEffect(() => {
    if (!enabled && active) finish(false);
  }, [enabled, active, finish]);
  useEffect(
    () => () => {
      session.current?.end();
      releaseWatch.current?.();
    },
    [],
  );

  // A row that is gone cannot stay selected.
  useEffect(() => {
    if (selectedId !== null && !byId.has(selectedId)) setSelectedId(null);
  }, [selectedId, byId]);

  // Cmd/Ctrl+Z takes back the last move, as the state's own Undo does; redo has nothing to put back here.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const shortcut = historyShortcut(event);
      if (!shortcut || event.isComposing || session.current || !isPageTarget(event.target)) return;
      event.preventDefault();
      if (shortcut === 'undo') undo();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [active, undo]);

  // Escape: deselect, then finish (a drag in progress handles its own Escape first).
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || session.current) return;
      event.preventDefault();
      if (selectedId !== null) setSelectedId(null);
      else p.current.draft.leave();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, selectedId]);

  // ---- dragging ------------------------------------------------------------------------------

  const beginDrag = useCallback(
    (pendingDrag: PendingDrag) => {
      const current = p.current;
      const list = current.listRef.current;
      const rowEl = list?.querySelector<HTMLElement>(`:scope > [data-flip="${rowFlipKey(pendingDrag.id)}"]`);
      if (!list || !rowEl) return;
      // Nothing may still be springing a row that the finger is about to carry.
      for (const el of list.querySelectorAll<HTMLElement>(ROW_SELECTOR)) el.getAnimations?.().forEach((animation) => animation.cancel());
      clearRowStyles(list);
      session.current?.end();
      const domRows = Array.from(list.querySelectorAll<HTMLElement>(ROW_SELECTOR));
      // A slot among the rows on screen as a position in the whole order, by the row in it: with Earlier hidden,
      // the running section's heading stands above rows that are folded away (#255).
      const positionOf = (slot: number) => idsRef.current.indexOf(rowId(domRows[slot]));
      const from = idsRef.current.indexOf(pendingDrag.id);
      if (from < 0) return;
      const tabbar = Number.parseFloat(getComputedStyle(list).getPropertyValue('--tab-h')) || 0;
      const rowsNow = () => idsRef.current.map((rowKey) => byIdRef.current.get(rowKey)).filter((row): row is PlanActivity => row !== undefined);
      const draft = (to: number, over: boolean): Drag => {
        const preview = previewMove(rowsNow(), from, to, current.serviceStartMinutes);
        return { id: pendingDrag.id, from, to, over, changes: preview.changes, times: new Map(preview.order.map((row) => [row.id, row.plannedStartMinutes])) };
      };
      setDrag(draft(from, false));
      session.current = startDrag({
        list,
        row: rowEl,
        start: pendingDrag.start,
        grab: pendingDrag.grab,
        header: current.headerRef.current,
        motion: current.motion,
        wide: current.wide,
        bottomInset: current.wide ? 0 : tabbar,
        onSlot: (domTo) => {
          const to = positionOf(domTo);
          setDrag((now) => (now && now.to === to && !now.over ? now : draft(to, false)));
        },
        onOverCancel: (over) => setDrag((now) => (now && now.over === over ? now : over ? draft(from, true) : { ...now!, over: false })),
        onDrop: (drop) => {
          session.current = null;
          setDrag(null);
          if (drop.to === drop.from) return;
          drop_(drop, positionOf(drop.to));
        },
        onCancel: () => {
          session.current = null;
          setDrag(null);
          current.announce(MOVE_CANCELLED);
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** A drop that moves the row: the rows take their new places, the lifted one settles into its slot with the finger's speed. */
  const drop_ = useCallback(
    (info: DropInfo, target: number) => {
      const current = p.current;
      const list = current.listRef.current;
      if (!list) return;
      // The drop's positions are among the rows on screen: `target` is the drop's place in the whole order.
      const from = idsRef.current.indexOf(info.id);
      // The snapshot is taken with every transform still on, so each row moves from where it is seen.
      current.markRows({ skip: info.id });
      for (const el of list.querySelectorAll<HTMLElement>(ROW_SELECTOR)) {
        if (rowId(el) === info.id) {
          el.style.translate = '';
          el.style.scale = '';
        } else {
          el.style.translate = '';
          delete el.dataset.shift;
        }
      }
      settle.current = { id: info.id, visualTop: info.visualTop, velocity: info.velocity, scale: info.scale };
      commit(info.id, from, target, 'move');
      setSettleTick((tick) => tick + 1);
    },
    [commit],
  );

  // The lifted row springs from where the finger left it to where it now rests.
  useLayoutEffect(() => {
    const pendingSettle = settle.current;
    settle.current = null;
    const list = p.current.listRef.current;
    if (!pendingSettle || !list) return;
    const el = list.querySelector<HTMLElement>(`:scope > [data-flip="${rowFlipKey(pendingSettle.id)}"]`);
    if (!el) return;
    el.dataset.lifted = '';
    settleLifted(el, { from: pendingSettle.visualTop - el.getBoundingClientRect().top, velocity: pendingSettle.velocity, scale: pendingSettle.scale }, p.current.motion);
  }, [settleTick]);

  // A row held in the air by a fixture: posed once, as a drag would leave it, with nothing listening. It waits for
  // the width so the lift scale is the one for it (102% from 900, 97% under).
  const posed = useRef(false);
  useLayoutEffect(() => {
    const carry = p.current.initial?.carry;
    const list = p.current.listRef.current;
    if (posed.current || !carry || !list || !widthKnown) return;
    posed.current = true;
    poseDrag(list, { ...carry, wide: p.current.wide });
  }, [widthKnown]);

  // A hold has asked for a drag: it begins once the rows have condensed, and measures them as they now are.
  useLayoutEffect(() => {
    const asked = request.current;
    if (!asked || !active) return;
    request.current = null;
    releaseWatch.current?.();
    beginDrag(asked);
  }, [dragTick, active, beginDrag]);

  const onLongPress = useCallback(
    (startAt: DragStart, row: HTMLElement) => {
      const current = p.current;
      if (!current.enabled) return;
      const id = Number((row.dataset.flip as string).slice(1));
      request.current = { start: startAt, id, grab: startAt.clientY - row.getBoundingClientRect().top };
      // The drag begins after the next render. A finger that lifts before then must not leave a row stuck in the air.
      releaseWatch.current?.();
      const lifted = (event: Event) => {
        if ((event as PointerEvent).pointerId !== startAt.pointerId) return;
        request.current = null;
        releaseWatch.current?.();
      };
      document.addEventListener('pointerup', lifted, true);
      document.addEventListener('pointercancel', lifted, true);
      releaseWatch.current = () => {
        document.removeEventListener('pointerup', lifted, true);
        document.removeEventListener('pointercancel', lifted, true);
        releaseWatch.current = null;
      };
      if (!active) start(undefined, false);
      setDragTick((tick) => tick + 1);
    },
    [active, start],
  );

  const onGripDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, row: HTMLElement) => {
      event.preventDefault();
      const id = Number((row.dataset.flip as string).slice(1));
      request.current = {
        start: { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, pointerType: event.pointerType },
        id,
        grab: event.clientY - row.getBoundingClientRect().top,
      };
      setDragTick((tick) => tick + 1);
    },
    [],
  );

  // After a move from the keyboard or the bar, focus is on the moved row, not where React left it.
  const orderSignature = orderKey(ids);
  useEffect(() => {
    const id = focusAfter.current;
    if (id === null) return;
    focusAfter.current = null;
    p.current.rowRefs.current?.get(id)?.focus({ preventScroll: false });
  }, [orderSignature]);

  // ---- incoming plans ------------------------------------------------------------------------

  /**
   * What to do with a plan that arrived from Rock. Nothing lands under a finger. The draft lies over whatever
   * arrives otherwise, and Save asks about a clash.
   */
  const admit = useCallback((): PlanVerdict => (session.current ? 'hold' : 'apply'), []);

  // ---- what the rows show --------------------------------------------------------------------

  const rowReorder = useCallback(
    (activity: PlanActivity): ItemReorder | undefined => {
      if (!active) return undefined;
      const id = activity.id;
      return {
        selected: selectedId === id,
        onSelect: () => setSelectedId((now) => (now === id ? null : id)),
        onGripDown,
        onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
          if (selectedId !== id || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
          event.preventDefault();
          moveBy(id, event.key === 'ArrowUp' ? -1 : 1);
        },
        was: (drag ? drag.changes : was).get(id),
      };
    },
    [active, selectedId, onGripDown, moveBy, drag, was],
  );

  const selectedIndex = selectedId === null ? -1 : ids.indexOf(selectedId);

  return {
    active,
    /** A finger is carrying a row. */
    dragging: drag !== null,
    /** The finger is over the header: releasing cancels. */
    overCancel: drag?.over ?? false,
    selectedId,
    moves: moves.length,
    canUndo: moves.length > 0,
    canMoveUp: selectedIndex > 0,
    canMoveDown: selectedIndex >= 0 && selectedIndex < ids.length - 1,
    start,
    finish,
    undo,
    moveSelected,
    moveBy,
    /** The start time a row would have at the slot being dragged to, in minutes. */
    previewStart: (id: number): number | undefined => drag?.times.get(id),
    rowReorder,
    onLongPress,
    admit,
    /** Reordering holds what awareness shows (the change bar, dots and editing marks) until Done. */
    holding: active,
  };
}

export type Reorder = ReturnType<typeof useReorder>;
