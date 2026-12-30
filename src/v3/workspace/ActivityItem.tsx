'use client';

import {
  ArrowDownIcon,
  ArrowUpIcon,
  Bars2Icon,
  ChevronDownIcon,
  DocumentDuplicateIcon,
  PencilSquareIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { NARROW_MAX_WIDTH } from '@/v3/live-edit/useViewport';
import { DELETE_WIDTH, DUPLICATE_WIDTH, EDIT_WIDTH, lockDirection, releaseDecision, swipeOffset, useMotion } from '@/v3/motion';
import { cx, Dot, Tag, VisuallyHidden, type RowSyncState } from '@/v3/ui';
import type { TimeChange } from './reorder';
import type { DragStart } from './reorderDrag';
import { useLongPress } from './useLongPress';

/** An activity with no length reads as a dash, its "0 min" kept for screen readers (Dec 2026 prototype). */
const NO_TIME = '0 min';

/** "10:00 AM" with a smaller, muted AM or PM (Dec 2026 prototype); the text reads the same. */
function Clock({ time }: { time: string }) {
  const parts = /^(\d{1,2}:\d{2}) ([AP]M)$/.exec(time);
  if (!parts) return <>{time}</>;
  return (
    <>
      {parts[1]}
      <span className="v3-act-ap"> {parts[2]}</span>
    </>
  );
}

/** A heading's row reads as a heading to assistive tech; an activity's row is left as it is. */
function HeadingLevel({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <h3 className="v3-sec-h3">{children}</h3> : <>{children}</>;
}

/** Which side of the row is open: start = swiped right (Edit), end = swiped left (Duplicate, Delete). */
export type SwipeSide = 'start' | 'end';

/** The action area behind each side of the row (SPEC 14.4): Edit 88 px, Duplicate 80 px and Delete 80 px. */
export const SWIPE_WIDTH: Record<SwipeSide, number> = { start: EDIT_WIDTH, end: DUPLICATE_WIDTH + DELETE_WIDTH };

/** Touch-only from 900 up: a mouse swipe is a prototype convenience under that width (14.14). */
const DESKTOP_QUERY = `(min-width: ${NARROW_MAX_WIDTH + 1}px)`;
const TEXT_FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
/** The finger's speed is read over this window. */
const VELOCITY_WINDOW_MS = 100;

/** A step of Undo in Cards that is not stored yet, or was not (runsheet 542). */
const ROW_SYNC: Record<RowSyncState, { label: string; tone: 'quiet' | 'warn' | 'bad' }> = {
  saving: { label: 'Changed', tone: 'quiet' },
  local: { label: 'Changed', tone: 'warn' },
  notSaved: { label: 'Not saved', tone: 'bad' },
};

const sign = (side: SwipeSide) => (side === 'start' ? 1 : -1);

/** Where a closed or open row rests, as a signed translate (right is positive). */
function restOffset(side: SwipeSide | null): number {
  return side ? sign(side) * SWIPE_WIDTH[side] : 0;
}

/** What the row needs to offer its actions. Absent means the buttons are not in the page at all. */
export interface ItemSwipe {
  /** Present only when an editor is available: without it a right swipe has nothing to reveal. */
  onEdit?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** A structural change is in flight: Duplicate and Delete wait for it. */
  busy: boolean;
}

/** Reordering state (SPEC 14.5): the row is condensed with a handle, and a tap or Space selects it. */
export interface ItemReorder {
  selected: boolean;
  onSelect: () => void;
  /** The finger landed on the handle: the drag starts at once, with no wait. */
  onGripDown: (event: ReactPointerEvent<HTMLElement>, row: HTMLElement) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  /** The start time this row had before the last move, when the move changed it. */
  was?: TimeChange;
}

/** A section heading (runsheet 255): no start time or length, its set time at the right. */
export interface ItemHeading {
  setTime: string;
  /** "3 min over" or "3 min free", in the warning colour. */
  off: string;
  /** Nothing to open: plain text, not a button. */
  plain: boolean;
}

export interface ActivityItemProps {
  /** Identity for the list motion (data-flip). */
  flipKey: string;
  /** Plain title, for the action buttons' names. */
  label: string;
  start: string;
  duration: string;
  title: ReactNode;
  people?: ReactNode;
  /** The one line under a stacked row (a team's note, the songs or a detail preview). */
  sub?: ReactNode;
  /**
   * Issue 330, the wide row (timeline column 600 and wider, 900 and up): the songs line that replaces `sub`
   * in the activity column, and the notes column. The stylesheet shows these or `sub`, never both.
   */
  wideSub?: ReactNode;
  notes?: ReactNode;
  change?: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  sync?: RowSyncState;
  quiet?: boolean;
  past?: boolean;
  swipe?: ItemSwipe;
  /** The side this row is open on, or null. The parent keeps one row open at a time. */
  open: SwipeSide | null;
  /** The row opened or closed itself (a release). */
  onOpenChange: (side: SwipeSide | null) => void;
  /** A swipe began here: any other open row closes. */
  onSwipeStart: () => void;
  /** A finger is down on this row (a swipe may begin). */
  onHold: (down: boolean) => void;
  /** Reordering is on: the row is condensed and selectable. Absent otherwise. */
  reorder?: ItemReorder;
  /** A hold of 450 ms on the row starts reordering, and the same finger drags it. Absent for roles without the gesture. */
  onLongPress?: (start: DragStart, row: HTMLElement) => void;
  headerRef?: (el: HTMLButtonElement | null) => void;
  /** Short date shown when prep starts on another date than the event. */
  prepDay?: string | null;
  /** Inline prep start editor on the first activity's time (sibling button, never nested). */
  prepEdit?: { label: string; onPress: () => void };
  children?: ReactNode;
  heading?: ItemHeading;
  /** A draft mark on the whole row (runsheet 542). */
  markClass?: string;
}

interface Drag {
  pointerId: number;
  x0: number;
  y0: number;
  textField: boolean;
  /** How far the row was open when the finger landed, in its opening direction. */
  startAmount: number;
  side: SwipeSide | null;
  locked: boolean;
  samples: Array<{ x: number; t: number }>;
}

/**
 * One activity row of the timeline (SPEC 14.4). It renders the revision 6 activity row, with the
 * row's content on a layer that slides over the action buttons. The buttons are rendered only when
 * "swipe" is given (planners, editing on) and stay inert until their side is open.
 *
 * The finger moves the layer directly. Past the action width it travels at 22% of the finger and the
 * buttons stretch. A release decides open or closed and never runs an action. The layer is positioned
 * by hand (translate, never a layout property), so React renders its first position only.
 */
export function ActivityItem(props: ActivityItemProps) {
  const {
    flipKey,
    label,
    start,
    duration,
    title,
    people,
    sub,
    wideSub,
    notes,
    change,
    expanded,
    onToggle,
    sync,
    quiet,
    past,
    swipe,
    open,
    onOpenChange,
    onSwipeStart,
    onHold,
    reorder,
    onLongPress,
    headerRef,
    children,
    prepDay,
    prepEdit,
    heading,
    markClass,
  } = props;
  const motion = useMotion();
  const bodyId = useId();
  const syncInfo = sync ? ROW_SYNC[sync] : null;

  const liRef = useRef<HTMLLIElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const startActions = useRef<HTMLDivElement>(null);
  const endActions = useRef<HTMLDivElement>(null);

  // Swipe is dropped for a row that loses its buttons (editing turned off): it must be at rest.
  const swipeable = Boolean(swipe);
  const hasStart = Boolean(swipe?.onEdit);
  const [initialTranslate] = useState(() => (open ? `${restOffset(open)}px 0` : undefined));
  const [initialReveal] = useState(() => (open === 'end' ? `${-restOffset(open)}px` : undefined));

  const offset = useRef(restOffset(open));
  const target = useRef<SwipeSide | null>(open);
  const spring = useRef<{ stop(): void } | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const callbacks = useRef({ onOpenChange, onSwipeStart, onHold });
  callbacks.current = { onOpenChange, onSwipeStart, onHold };
  const longPress = useRef(onLongPress);
  longPress.current = onLongPress;
  const press = useLongPress({
    enabled: Boolean(onLongPress),
    target: liRef,
    motion,
    onFire: (start) => {
      // The hold became a drag: it is no swipe and no tap, and nothing waits on a finger any more.
      drag.current = null;
      callbacks.current.onHold(false);
      suppressClick.current = true;
      if (liRef.current) longPress.current?.(start, liRef.current);
    },
  });

  const paint = useCallback((signed: number) => {
    offset.current = signed;
    const slide = slideRef.current;
    if (!slide) return;
    slide.style.translate = signed === 0 ? '' : `${signed}px 0`;
    // Issue 377: the buttons are hidden at rest (see workspace.css), so a drag shows them from its first pixel.
    if (signed === 0) liRef.current?.removeAttribute('data-moved');
    else liRef.current?.setAttribute('data-moved', '');
    slide.style.setProperty('--swipe-reveal-end', signed < 0 ? `${-signed}px` : '0');
    // Past the action width the buttons stretch with the gap.
    if (startActions.current) startActions.current.style.width = signed > SWIPE_WIDTH.start ? `${signed}px` : '';
    if (endActions.current) endActions.current.style.width = -signed > SWIPE_WIDTH.end ? `${-signed}px` : '';
  }, []);

  const settle = useCallback(
    (side: SwipeSide | null, velocity: number) => {
      target.current = side;
      spring.current?.stop();
      const to = restOffset(side);
      const from = offset.current;
      // A row never passes rest on the way back, so the colour of the other side cannot flash.
      const keepSide = to !== 0 ? Math.sign(to) : Math.sign(from);
      const clamp = (p: number) => (side === null ? (keepSide >= 0 ? Math.max(0, p) : Math.min(0, p)) : p);
      spring.current = motionRef.current.springTo({
        from,
        to,
        velocity,
        name: 'spatialFast',
        set: (p) => paint(clamp(p)),
        done: () => {
          paint(to);
          spring.current = null;
        },
      });
    },
    [paint],
  );

  // The parent closed this row (another row, a tap elsewhere, Escape, a scroll) or it lost its buttons.
  useEffect(() => {
    if (!swipeable) {
      // The buttons are gone (editing ended mid-gesture): drop the gesture and put the row back.
      if (drag.current) callbacks.current.onHold(false);
      drag.current = null;
      if (target.current !== null || offset.current !== 0) settle(null, 0);
      return;
    }
    if (open !== target.current) settle(open, 0);
  }, [open, swipeable, settle]);
  useEffect(
    () => () => {
      spring.current?.stop();
      // A row that goes away under a finger must not leave the workspace holding its updates.
      if (drag.current) callbacks.current.onHold(false);
    },
    [],
  );

  /** A press that did not become a swipe (a tap, a scroll, a cancel) leaves the row at rest, even if it caught the row mid-spring. */
  const rest = () => {
    if (offset.current !== restOffset(target.current)) settle(target.current, 0);
  };

  const release = (velocity: number) => {
    const d = drag.current;
    drag.current = null;
    callbacks.current.onHold(false);
    if (!d?.locked || !d.side) {
      rest();
      return;
    }
    const amount = Math.abs(offset.current);
    const next = releaseDecision({ offset: amount, velocity, actionWidth: SWIPE_WIDTH[d.side] }) === 'open' ? d.side : null;
    settle(next, velocity * sign(d.side));
    callbacks.current.onOpenChange(next);
  };

  // React bubbles events from the portaled activity menu through this row; only
  // physical descendants should participate in the row's gesture state machine.
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (!event.isPrimary || (!swipeable && !onLongPress)) return;
    const touch = event.pointerType === 'touch' || event.pointerType === 'pen';
    if (!touch && (event.button !== 0 || window.matchMedia?.(DESKTOP_QUERY).matches)) return;
    suppressClick.current = false;
    const target = event.target as Element;
    const textField = Boolean(target.closest?.(TEXT_FIELD));
    // A hold on the row itself starts reordering. A press on a button in the expanded body does not.
    if (onLongPress && !textField && target.closest?.('.v3-act-h')) press.down(event);
    if (!swipeable) return;
    spring.current?.stop();
    spring.current = null;
    const current = offset.current;
    drag.current = {
      pointerId: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      textField,
      startAmount: Math.min(Math.abs(current), SWIPE_WIDTH[current > 0 ? 'start' : 'end']),
      side: current === 0 ? null : current > 0 ? 'start' : 'end',
      locked: false,
      samples: [{ x: event.clientX, t: event.timeStamp }],
    };
    callbacks.current.onHold(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    press.move(event);
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId || !swipeable) return;
    const dx = event.clientX - d.x0;
    const dy = event.clientY - d.y0;
    if (!d.locked) {
      const lock = lockDirection(dx, dy, d.textField);
      if (lock === 'pending') return;
      const side: SwipeSide | null = d.side ?? (dx > 0 ? 'start' : 'end');
      if (lock === 'scroll' || (side === 'start' && !hasStart)) {
        // The page scrolls (or there is nothing on this side): the row stays where it was.
        drag.current = null;
        callbacks.current.onHold(false);
        rest();
        return;
      }
      d.locked = true;
      d.side = side;
      press.cancel();
      suppressClick.current = true;
      try {
        (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
      } catch {
        /* a pointer that is already gone cannot be captured */
      }
      callbacks.current.onSwipeStart();
    }
    d.samples.push({ x: event.clientX, t: event.timeStamp });
    while (d.samples.length > 2 && event.timeStamp - d.samples[0].t > 2 * VELOCITY_WINDOW_MS) d.samples.shift();
    const side = d.side as SwipeSide;
    const travel = d.startAmount + sign(side) * dx;
    paint(sign(side) * swipeOffset(travel, SWIPE_WIDTH[side]));
  };

  /** The finger's speed over the last 100 ms before it lifted, in the opening direction. A finger that stopped before lifting is not moving. */
  const velocity = (liftedAt: number): number => {
    const d = drag.current;
    if (!d || !d.side) return 0;
    const recent = d.samples.filter((sample) => liftedAt - sample.t <= VELOCITY_WINDOW_MS);
    if (recent.length < 2) return 0;
    const first = recent[0];
    const last = recent[recent.length - 1];
    const dt = last.t - first.t;
    return dt > 0 ? ((last.x - first.x) / dt) * 1000 * sign(d.side) : 0;
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    press.cancel();
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    release(velocity(event.timeStamp));
  };
  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    press.cancel();
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    release(0);
  };

  // The tap that ends a swipe is not a tap, and the first tap on an open row only closes it.
  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (suppressClick.current) {
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (target.current !== null) {
      event.preventDefault();
      event.stopPropagation();
      settle(null, 0);
      callbacks.current.onOpenChange(null);
    }
  };

  const run = (action: () => void) => () => {
    settle(null, 0);
    callbacks.current.onOpenChange(null);
    action();
  };

  const buttons = swipe ? (
    <>
      {swipe.onEdit ? (
        <div
          ref={startActions}
          className="v3-ws-act v3-ws-act-start"
          inert={open !== 'start'}
          aria-hidden={open !== 'start' || undefined}
        >
          <button
            type="button"
            className="v3-ws-act-b"
            data-action="edit"
            tabIndex={open === 'start' ? 0 : -1}
            aria-label={`Edit ${label}`}
            onClick={run(swipe.onEdit)}
          >
            <PencilSquareIcon aria-hidden="true" className="v3-ic" />
            <span>Edit</span>
          </button>
        </div>
      ) : null}
      <div ref={endActions} className="v3-ws-act v3-ws-act-end" inert={open !== 'end'} aria-hidden={open !== 'end' || undefined}>
        <button
          type="button"
          className="v3-ws-act-b"
          data-action="duplicate"
          tabIndex={open === 'end' ? 0 : -1}
          disabled={swipe.busy}
          aria-label={`Duplicate ${label}`}
          onClick={run(swipe.onDuplicate)}
        >
          <DocumentDuplicateIcon aria-hidden="true" className="v3-ic" />
          <span>Duplicate</span>
        </button>
        <button
          type="button"
          className="v3-ws-act-b"
          data-action="delete"
          tabIndex={open === 'end' ? 0 : -1}
          disabled={swipe.busy}
          aria-label={`Delete ${label}`}
          onClick={run(swipe.onDelete)}
        >
          <TrashIcon aria-hidden="true" className="v3-ic" />
          <span>Delete</span>
        </button>
      </div>
    </>
  ) : null;

  // A heading shows no start time, so a move has no old one to show either.
  const was = heading ? undefined : reorder?.was;
  const content = (
    <>
      {heading ? null : <span className="v3-act-time">
        <span className="v3-act-start">
          <Clock time={start} />
          {prepDay ? <span className="v3-prep-day-tag">{prepDay}</span> : null}
        </span>
        <span className="v3-act-dur">
          {duration === NO_TIME ? (
            <>
              <span aria-hidden="true">–</span>
              <VisuallyHidden>{duration}</VisuallyHidden>
            </>
          ) : (
            duration
          )}
        </span>
      </span>}
      <span>
        <span className="v3-act-title">
          {change ? <Dot /> : null}
          {sync === 'saving' ? <Dot hollow /> : null}
          <span>{title}</span>
        </span>
        {was ? (
          <span className="v3-act-ppl v3-act-was">
            {was.direction === 'earlier' ? <ArrowUpIcon aria-hidden="true" className="v3-ic-s" /> : <ArrowDownIcon aria-hidden="true" className="v3-ic-s" />}
            <VisuallyHidden>{was.direction === 'earlier' ? 'Earlier. ' : 'Later. '}</VisuallyHidden>
            Was {was.was}
          </span>
        ) : people ? (
          <span className="v3-act-ppl">{people}</span>
        ) : null}
        {sub ? <span className="v3-act-sub">{sub}</span> : null}
        {wideSub && !reorder ? <span className="v3-act-wsub">{wideSub}</span> : null}
        {change ? <span className="v3-act-chg">{change}</span> : null}
        {syncInfo ? (
          <span className="v3-act-state">
            <Tag tone={syncInfo.tone}>{syncInfo.label}</Tag>
          </span>
        ) : null}
      </span>
      {heading ? (
        <span className="v3-sec-t">
          {heading.setTime}
          {heading.setTime && heading.off ? ' · ' : null}
          {heading.off ? <span className="v3-sec-off">{heading.off}</span> : null}
        </span>
      ) : null}
      {notes !== undefined && !reorder && !heading ? <span className="v3-act-notes">{notes}</span> : null}
      {heading?.plain ? null : <ChevronDownIcon aria-hidden="true" className="v3-ic v3-chev" />}
    </>
  );

  return (
    <li
      ref={liRef}
      className={cx('v3-act', 'v3-ws-item', quiet && 'v3-act-quiet', past && 'v3-act-past', reorder && 'v3-act-condensed', was && 'v3-act-changed', heading && 'v3-sec', markClass)}
      data-open={expanded && !reorder}
      data-flip={flipKey}
      data-swipe={open ?? undefined}
      data-selected={reorder?.selected || undefined}
    >
      {buttons}
      <div
        ref={slideRef}
        className="v3-ws-slide"
        style={initialTranslate ? { translate: initialTranslate, '--swipe-reveal-end': initialReveal } as React.CSSProperties : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClickCapture={onClickCapture}
      >
        <HeadingLevel on={Boolean(heading)}>
          {heading?.plain ? (
            <span className="v3-act-h">
              {content}
            </span>
          ) : (
            <button
              ref={headerRef}
              type="button"
              className="v3-act-h"
              aria-expanded={reorder ? undefined : expanded}
              aria-pressed={reorder ? reorder.selected : undefined}
              aria-controls={!reorder && expanded && children ? bodyId : undefined}
              onClick={reorder ? reorder.onSelect : onToggle}
              onKeyDown={reorder?.onKeyDown}
            >
              {content}
            </button>
          )}
        </HeadingLevel>
        {!heading && prepEdit ? (
          <button
            type="button"
            className="v3-prep-pencil"
            aria-haspopup="dialog"
            aria-label={prepEdit.label}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              prepEdit.onPress();
            }}
          >
            <PencilSquareIcon aria-hidden="true" className="v3-ic-s" />
          </button>
        ) : null}
        {reorder ? (
          <span
            className="v3-act-grip"
            aria-hidden="true"
            onPointerDown={(event) => {
              // The handle drags at once. It is not a swipe, a hold or a tap on the row.
              event.stopPropagation();
              if (liRef.current && event.isPrimary) reorder.onGripDown(event, liRef.current);
            }}
          >
            <Bars2Icon className="v3-ic" />
          </span>
        ) : null}
        {!reorder && expanded && children ? (
          <div className="v3-act-b" id={bodyId}>
            {children}
          </div>
        ) : null}
      </div>
    </li>
  );
}
