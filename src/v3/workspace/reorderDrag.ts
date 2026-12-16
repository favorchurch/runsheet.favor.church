import type { MotionApi } from '@/v3/motion';
import { edgeScroll, liftScale, overCancelZone, slotIndex, slotShift, type SlotRow } from './reorder';

/**
 * The drag of one activity row (SPEC 14.5). It owns the pointer from the long press or the handle
 * until the drop: the lifted row follows the finger exactly, neighbours slide to open the slot,
 * the page scrolls at its edges, and a release over the header cancels. It only moves things by
 * transform and reports decisions; the workspace decides what a drop saves.
 *
 * Rows are measured by offset, not by bounding box, so a row that is still springing from an
 * earlier change is measured where it will rest. Document coordinates keep the lifted row under the
 * finger while the page scrolls.
 */

/** The rows a drag moves: every activity row of the list, in order. Their ids are read from data-flip="a<id>". */
export const ROW_SELECTOR = ':scope > li[data-flip^="a"]';
export const rowId = (el: HTMLElement) => Number((el.dataset.flip as string).slice(1));

/** Where one row sits in the document, ignoring any transform on it. */
function measure(list: HTMLElement, el: HTMLElement): SlotRow {
  const listTop = list.getBoundingClientRect().top + window.scrollY;
  return { top: listTop + el.offsetTop, height: el.offsetHeight };
}

/** A short buzz where the device allows one (14.12). Never in reduced motion. */
export function haptic(pattern: number | number[], mode: MotionApi['mode']): void {
  if (mode === 'reduced') return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* a browser that refuses vibration is not an error */
  }
}

const VELOCITY_WINDOW_MS = 100;

export interface DragStart {
  pointerId: number;
  clientX: number;
  clientY: number;
  pointerType: string;
}

export interface DropInfo {
  id: number;
  from: number;
  to: number;
  /** Where the lifted row is on screen (its top edge, without the lift scale), and how fast it was going (px/s, down is positive). */
  visualTop: number;
  velocity: number;
  scale: number;
}

export interface DragOptions {
  list: HTMLElement;
  /** The row being dragged (its li). */
  row: HTMLElement;
  start: DragStart;
  /** Where on the row the finger holds it, in px from its top. Measured by the caller before rows changed size. */
  grab: number;
  header: HTMLElement | null;
  motion: Pick<MotionApi, 'mode' | 'springTo'>;
  /** 900 and up: the lifted row grows to 102% instead of detaching to 97%. */
  wide: boolean;
  /** Height at the bottom the page scrolls under (the tab bar), in px. */
  bottomInset: number;
  /** The slot under the lifted row changed. Not called while the finger is over the header. */
  onSlot(to: number): void;
  onOverCancel(over: boolean): void;
  /** Released over the page. */
  onDrop(drop: DropInfo): void;
  /** Released over the header, Escape, or the browser took the pointer. */
  onCancel(reason: 'header' | 'escape' | 'lost'): void;
}

export interface DragSession {
  /** Stop listening. Leaves rows where they are: the caller settles them. */
  end(): void;
}

interface Shift {
  el: HTMLElement;
  value: number;
  target: number;
  spring: { stop(): void } | null;
}

/** Removes every inline transform and lift mark a drag put on the rows. */
export function clearRowStyles(list: HTMLElement): void {
  for (const el of list.querySelectorAll<HTMLElement>(ROW_SELECTOR)) {
    el.style.translate = '';
    el.style.scale = '';
    delete el.dataset.lifted;
    delete el.dataset.shift;
  }
}

export function startDrag(options: DragOptions): DragSession {
  const { list, row, start, header, motion, wide, bottomInset } = options;
  const rows = Array.from(list.querySelectorAll<HTMLElement>(ROW_SELECTOR));
  const from = rows.indexOf(row);
  const id = rowId(row);
  const natural = rows.map((el) => measure(list, el));
  const lifted = natural[from];
  const scale = liftScale(wide);
  const grab = Math.max(0, Math.min(options.grab, lifted.height));
  const shifts = new Map<number, Shift>();
  for (const [i, el] of rows.entries()) if (i !== from) shifts.set(i, { el, value: 0, target: 0, spring: null });

  let clientY = start.clientY;
  let slot = from;
  let over = false;
  let ended = false;
  let frame = 0;
  const samples: Array<{ y: number; t: number }> = [{ y: start.clientY, t: performance.now() }];

  row.dataset.lifted = '';
  row.style.scale = String(scale);

  const headerBottom = () => header?.getBoundingClientRect().bottom ?? 0;
  /** The lifted row's offset from where it rests, in px. */
  const offset = () => clientY + window.scrollY - grab - lifted.top;

  function openSlot(to: number) {
    for (const [i, shift] of shifts) {
      const target = slotShift(i, from, to, lifted.height);
      if (target === shift.target) continue;
      shift.target = target;
      shift.el.dataset.shift = String(target);
      shift.spring?.stop();
      shift.spring = motion.springTo({
        from: shift.value,
        to: target,
        name: 'spatialFast',
        set: (position) => {
          shift.value = position;
          shift.el.style.translate = position === 0 ? '' : `0 ${position}px`;
        },
        done: () => {
          shift.spring = null;
        },
      });
    }
  }

  function update() {
    const dy = offset();
    row.style.translate = `0 ${dy}px`;
    const nowOver = overCancelZone(clientY, headerBottom());
    if (nowOver !== over) {
      over = nowOver;
      options.onOverCancel(over);
    }
    // Over the header the rows return to their own order: nothing would be saved.
    const next = over ? from : slotIndex(natural, from, lifted.top + dy + lifted.height / 2);
    if (next !== slot) {
      slot = next;
      openSlot(slot);
      haptic(4, motion.mode);
      if (!over) options.onSlot(slot);
    } else if (!over && next === from) {
      options.onSlot(slot);
    }
  }

  function loop() {
    if (ended) return;
    const speed = edgeScroll(clientY, headerBottom(), window.innerHeight - bottomInset);
    if (speed !== 0) {
      window.scrollBy(0, speed);
      update();
    }
    frame = requestAnimationFrame(loop);
  }

  const mine = (event: PointerEvent) => event.pointerId === start.pointerId;

  function velocity(at: number): number {
    const recent = samples.filter((sample) => at - sample.t <= VELOCITY_WINDOW_MS);
    if (recent.length < 2) return 0;
    const first = recent[0];
    const last = recent[recent.length - 1];
    return last.t > first.t ? ((last.y - first.y) / (last.t - first.t)) * 1000 : 0;
  }

  function onMove(event: PointerEvent) {
    if (!mine(event)) return;
    clientY = event.clientY;
    samples.push({ y: event.clientY, t: performance.now() });
    while (samples.length > 2 && performance.now() - samples[0].t > 2 * VELOCITY_WINDOW_MS) samples.shift();
    update();
  }
  /** Everything back at rest with springs: the lifted row from where it is, neighbours from where they are. */
  function restore(speed = 0) {
    for (const shift of shifts.values()) {
      shift.spring?.stop();
      shift.target = 0;
      delete shift.el.dataset.shift;
      if (shift.value === 0) continue;
      shift.spring = motion.springTo({
        from: shift.value,
        to: 0,
        name: 'spatialFast',
        set: (position) => {
          shift.value = position;
          shift.el.style.translate = position === 0 ? '' : `0 ${position}px`;
        },
        done: () => {
          shift.spring = null;
        },
      });
    }
    settleLifted(row, { from: offset(), velocity: speed, scale }, motion);
  }

  function finish(event: PointerEvent) {
    if (!mine(event)) return;
    clientY = event.clientY;
    const cancel = overCancelZone(clientY, headerBottom());
    const drop: DropInfo = {
      id,
      from,
      to: cancel ? from : slot,
      visualTop: lifted.top + offset() - window.scrollY,
      velocity: velocity(performance.now()),
      scale,
    };
    end();
    haptic(8, motion.mode);
    if (cancel) {
      restore();
      options.onCancel('header');
    } else {
      // A drop where it started changes nothing: the row settles back and no save is made.
      if (drop.to === from) restore(drop.velocity);
      options.onDrop(drop);
    }
  }
  function lost(event: PointerEvent) {
    if (!mine(event)) return;
    end();
    restore();
    options.onCancel('lost');
  }
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    end();
    haptic(8, motion.mode);
    restore();
    options.onCancel('escape');
  }
  // A finger that began on the row would otherwise start scrolling the page once it moves.
  const noScroll = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault();
  };
  const noMenu = (event: Event) => event.preventDefault();

  function end() {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(frame);
    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('pointerup', finish, true);
    document.removeEventListener('pointercancel', lost, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('touchmove', noScroll);
    document.removeEventListener('contextmenu', noMenu);
    for (const shift of shifts.values()) shift.spring?.stop();
  }

  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerup', finish, true);
  document.addEventListener('pointercancel', lost, true);
  document.addEventListener('keydown', onKey, true);
  if (start.pointerType !== 'mouse') document.addEventListener('touchmove', noScroll, { passive: false });
  document.addEventListener('contextmenu', noMenu);
  update();
  frame = requestAnimationFrame(loop);
  return { end };
}

/**
 * Springs a lifted row to rest. `from` is how far it is from where it rests (px), `velocity` the
 * finger's speed carried in. The lift mark and scale go at the end, so the shadow stays while it settles.
 */
export function settleLifted(
  el: HTMLElement,
  { from, velocity, scale }: { from: number; velocity: number; scale: number },
  motion: Pick<MotionApi, 'springTo'>,
  done?: () => void,
): { stop(): void } {
  let pending = 2;
  const finished = () => {
    pending -= 1;
    if (pending > 0) return;
    el.style.translate = '';
    el.style.scale = '';
    delete el.dataset.lifted;
    done?.();
  };
  const move = motion.springTo({
    from,
    to: 0,
    velocity,
    name: 'spatialFast',
    set: (position) => {
      el.style.translate = position === 0 ? '' : `0 ${position}px`;
    },
    done: finished,
  });
  const grow = motion.springTo({
    from: scale,
    to: 1,
    name: 'spatialFast',
    restDelta: 0.002,
    restSpeed: 0.02,
    set: (value) => {
      el.style.scale = value === 1 ? '' : String(value);
    },
    done: finished,
  });
  return {
    stop() {
      move.stop();
      grow.stop();
    },
  };
}


/**
 * Holds a row in the air as a drag would, with no finger and no spring (fixtures and the renders they match).
 * `to` is the slot it is over and `below` how far below that slot's top it is held. Released over the header
 * ("over") it is parked behind the header and the rows keep their own order.
 */
export function poseDrag(list: HTMLElement, pose: { id: number; to: number; below?: number; over?: boolean; wide: boolean }): void {
  const rows = Array.from(list.querySelectorAll<HTMLElement>(ROW_SELECTOR));
  const from = rows.findIndex((el) => rowId(el) === pose.id);
  if (from < 0) return;
  const natural = rows.map((el) => measure(list, el));
  const lifted = natural[from];
  const slot = pose.over ? from : Math.max(0, Math.min(rows.length - 1, pose.to));
  const top = pose.over ? window.scrollY : natural[slot].top + (pose.below ?? 0);
  const row = rows[from];
  row.dataset.lifted = '';
  row.style.scale = String(liftScale(pose.wide));
  row.style.translate = `0 ${top - lifted.top}px`;
  for (const [i, el] of rows.entries()) {
    const shift = slotShift(i, from, slot, lifted.height);
    if (i === from || shift === 0) continue;
    el.dataset.shift = String(shift);
    el.style.translate = `0 ${shift}px`;
  }
}
