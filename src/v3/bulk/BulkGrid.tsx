'use client';

import { ChevronRightIcon, ClockIcon, PlusIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { RichTextContent } from '@/components/runsheet/RichTextContent';
import { durationInputText } from '@/lib/v3/plan/duration';
import { TITLE_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { CellBar, cellMark, cellSaveLabel, useKeyboardInset, useTouchKeyboard, type CellBarMove } from '@/v3/cell-bar';
import { ConflictNote } from '@/v3/editor/ConflictNote';
import { BulkFormatBar, SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { RichTextEditor } from '@/v3/editor/RichTextEditor';
import { fieldKey, type FieldEntry, type FieldSync, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { detailColumnKey, shownValue, storedValue } from '@/v3/sync/overlay';
import { useMinutesInput, useTitleDraft } from '@/v3/sync/useDrafts';
import { titleToStored } from '@/v3/sync/values';
import { Button, cx, EmptyValue, Toast, VisuallyHidden } from '@/v3/ui';
import { formatClock, peopleNames } from '@/v3/workspace/model';
import { useBulkGridContext } from './context';
import { VIEW_ONLY_HINT, locateLeft, moreColumnsStep, scrollState, tableColumns, teamEmphasis, type TableColumn } from './layout';

export interface BulkGridProps {
  /** Every activity as shown, local values included. */
  rows: readonly PlanActivity[];
  plan: Pick<ServicePlan, 'columns' | 'serviceStartMinutes'>;
  snapshot: FieldSyncSnapshot;
  sync: Pick<FieldSync, 'edit' | 'keepMine' | 'useTheirs'>;
  onAddActivity?: () => void;
  busy?: boolean;
  /** #305: view-only people. Every cell is plain text: nothing to type in, no Add activity. */
  readOnly?: boolean;
}

interface GridColumn {
  key: string;
  label: string;
  kind: 'title' | 'minutes' | 'rich';
}

/** The editable columns in Tab order: activity, minutes, then detail and each team note. */
export function gridColumns(plan: Pick<ServicePlan, 'columns'>): GridColumn[] {
  return tableColumns(plan)
    .filter((column): column is TableColumn & { kind: GridColumn['kind'] } => column.edit !== undefined)
    .map(({ key, label, kind }) => ({ key, label, kind }));
}

/**
 * Where Tab, Shift+Tab and Enter go from a cell (SPEC "Editing": Tab moves across, Enter moves down).
 * Tab wraps to the next row; null when the move would leave the grid. The cell bar's Previous, Next
 * and Same column next activity move the same way.
 */
export function nextCell(
  at: { row: number; col: number },
  key: 'Tab' | 'ShiftTab' | 'Enter',
  size: { rows: number; cols: number },
): { row: number; col: number } | null {
  if (key === 'Enter') return at.row + 1 < size.rows ? { row: at.row + 1, col: at.col } : null;
  const flat = at.row * size.cols + at.col + (key === 'Tab' ? 1 : -1);
  if (flat < 0 || flat >= size.rows * size.cols) return null;
  return { row: Math.floor(flat / size.cols), col: flat % size.cols };
}

type At = { row: number; col: number };
/** A cell by activity, so it stays the same cell when a reload moves its row. */
type CellRef = { id: number; col: number };
const cellId = (row: number, col: number) => `${row}:${col}`;
const HINT_MS = 4_000;
/** The end of a growing cell stays this far above the keyboard (or the grid's bottom edge). */
const CARET_GAP = 8;
/** Room kept between the sticky Activity column and a focused cell. */
const CELL_GAP = 12;
/** Long enough for a text cell's editor to mount and take focus. */
const CARET_SETTLE_MS = 50;

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function parseCell(el: Element | null): At | null {
  const id = el?.closest?.('[data-cell]')?.getAttribute('data-cell');
  if (!id) return null;
  const [row, col] = id.split(':').map(Number);
  return { row, col };
}

/**
 * Bulk edit on every width (SPEC 13.5 to 13.7, 13.9): the whole plan as a 10-column grid that scrolls
 * both ways inside its own frame, so the app never scrolls sideways. Column headers and Activity stay
 * put; a position bar, "Show more columns" and a soft edge say more columns are to the right. Start
 * and People are view only (tapping one says where to change it). The focused cell is ringed, its row
 * and column marked. A chosen team's column is emphasised and brought next to Activity; the other team
 * columns go quiet and stay editable. Cells save as you type through the same engine as the editor:
 * a pending cell is warm with a hollow dot, a failed one red with "!". On a touch keyboard the cell bar
 * sits on the keyboard. The frame takes pans only: no row action starts here.
 */
export function BulkGrid({ rows, plan, snapshot, sync, onAddActivity, busy, readOnly = false }: BulkGridProps) {
  const { view, now, offline } = useBulkGridContext();
  const table = useMemo(() => tableColumns(plan), [plan]);
  const columns = useMemo(() => table.filter((column) => column.edit !== undefined), [table]);
  const cells = useRef(new Map<string, HTMLElement>());
  const heads = useRef(new Map<string, HTMLTableCellElement>());
  const frameRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const thumbRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /** The text cell open for typing, by activity id. */
  const [active, setActive] = useState<CellRef | null>(null);
  const [focused, setFocused] = useState<At | null>(null);
  const [hint, setHint] = useState<{ text: string; at: number } | null>(null);
  const pendingFocus = useRef<At | null>(null);
  /** Escape hands focus back to the cell without opening its editor again. */
  const keepClosed = useRef(false);
  /** A move into a text cell is under way: focus is nowhere until its editor mounts and takes it. */
  const moving = useRef(false);
  /** The open text cell's editor: the shared formatting bar drives it (issue 322). */
  const [editor, setEditor] = useState<Editor | null>(null);
  const onEditor = useCallback((next: Editor | null) => setEditor(next), []);
  const touch = useTouchKeyboard();
  const keyboard = touch && focused !== null;
  const inset = useKeyboardInset(keyboard);

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    cells.current.get(cellId(target.row, target.col))?.focus();
  });

  // A reload can move or remove the focused row: read the focused cell again from the page.
  useLayoutEffect(() => {
    if (active && !rows.some((row) => row.id === active.id)) {
      moving.current = false;
      setActive(null);
    }
    if (moving.current) return;
    const el = document.activeElement;
    const at = el && tableRef.current?.contains(el) ? parseCell(el) : null;
    setFocused((prev) => (prev?.row === at?.row && prev?.col === at?.col ? prev : at));
    // Only a new set of rows can move a cell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(null), HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hint]);

  // Focus leaving the open text cell for anywhere but the shared bar closes the cell. The cell's own
  // blur covers most moves; this covers focus that went to the bar first and then elsewhere.
  useEffect(() => {
    if (!active) return;
    const open = active;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest || target.closest(`[${SHARED_BAR_ATTR}]`)) return;
      const at = parseCell(target);
      const row = rows.findIndex((r) => r.id === open.id);
      if (at && at.row === row && at.col === open.col) return;
      // Functional, so a cell opened by this same focus move is kept.
      setActive((current) => (current === open ? null : current));
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [active, rows]);

  // ---- sideways position: Activity's shadow, Show more columns, edge shade, position bar ----------
  const syncScroll = useCallback(() => {
    const wrap = wrapRef.current;
    const frame = frameRef.current;
    if (!wrap || !frame) return;
    const state = scrollState(wrap.scrollLeft, wrap.scrollWidth, wrap.clientWidth);
    frame.toggleAttribute('data-scrolled', state.scrolled);
    frame.toggleAttribute('data-end', state.end);
    frame.toggleAttribute('data-fits', state.fits);
    if (thumbRef.current) {
      thumbRef.current.style.left = `${state.thumbLeft}%`;
      thumbRef.current.style.width = `${state.thumbWidth}%`;
    }
  }, []);

  useLayoutEffect(() => {
    syncScroll();
    window.addEventListener('resize', syncScroll);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(syncScroll) : null;
    if (observer && wrapRef.current) observer.observe(wrapRef.current);
    return () => {
      window.removeEventListener('resize', syncScroll);
      observer?.disconnect();
    };
  }, [syncScroll]);

  const scrollWrapTo = useCallback(
    (left: number, smooth: boolean) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const behavior: ScrollBehavior = smooth && !reducedMotion() ? 'smooth' : 'auto';
      if (typeof wrap.scrollTo === 'function') wrap.scrollTo({ left, behavior });
      else wrap.scrollLeft = left;
      syncScroll();
    },
    [syncScroll],
  );

  const stickyWidth = () => heads.current.get(TITLE_FIELD_KEY)?.offsetWidth ?? 0;

  // Choosing a team brings its column next to Activity: at once when the grid opens with a team
  // chosen, with a smooth scroll when the team changes here (none under reduced motion).
  const located = useRef(false);
  useLayoutEffect(() => {
    const first = !located.current;
    located.current = true;
    const column = table.find((c) => teamEmphasis(c, view) === 'hit');
    const th = column ? heads.current.get(column.key) : undefined;
    if (!th) return;
    scrollWrapTo(locateLeft(th.offsetLeft, stickyWidth()), !first);
    // The column is located when the team changes, never when the plan reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const showMore = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    scrollWrapTo(wrap.scrollLeft + moreColumnsStep(wrap.clientWidth, stickyWidth()), true);
  };

  // ---- the on-screen keyboard: the grid ends at the cell bar, the tab bar and View button hide ----
  useLayoutEffect(() => {
    const host = frameRef.current?.closest<HTMLElement>('.v3-ws-bulk');
    if (!host) return;
    if (!keyboard) {
      host.style.removeProperty('--v3-kb-h');
      return;
    }
    host.style.setProperty('--v3-kb-h', `${(barRef.current?.offsetHeight ?? 0) + inset}px`);
    return () => {
      host.style.removeProperty('--v3-kb-h');
    };
  }, [keyboard, inset]);

  // The focused cell is kept in view (clear of the sticky header and Activity column), also once a
  // text cell's editor has mounted and taken focus.
  useEffect(() => {
    if (!focused) return;
    // After the editor's own focus scroll, which ignores the sticky column's margin.
    const timer = window.setTimeout(() => {
      const el = tableRef.current?.querySelector(`[data-cell="${cellId(focused.row, focused.col)}"]`);
      if (!el || typeof el.scrollIntoView !== 'function') return;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      // A cell wider than the room beside Activity shows its start, never hides it under Activity.
      const sticky = heads.current.get(TITLE_FIELD_KEY);
      const wrap = wrapRef.current;
      if (!sticky || !wrap || el === sticky || el.classList.contains('v3-bk-sticky')) return;
      const hidden = sticky.getBoundingClientRect().right + CELL_GAP - el.getBoundingClientRect().left;
      if (hidden > 0) wrap.scrollLeft -= hidden;
    }, CARET_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [focused, active]);

  /** A cell growing as it is typed in keeps its end above the keyboard. */
  const keepCaretInView = () => {
    const wrap = wrapRef.current;
    const cell = document.activeElement?.closest('td, th');
    if (!wrap || !cell || !wrap.contains(cell)) return;
    const below = cell.getBoundingClientRect().bottom - (wrap.getBoundingClientRect().bottom - CARET_GAP);
    if (below > 0) wrap.scrollTop += below;
  };

  const onFocusIn = (event: ReactFocusEvent) => {
    const at = parseCell(event.target as Element);
    if (!at) return;
    moving.current = false;
    setFocused((prev) => (prev && prev.row === at.row && prev.col === at.col ? prev : at));
  };
  const onFocusOut = () => {
    // Focus may move between a cell's view and its editor; decide once it has landed.
    // A move into a text cell keeps the cell bar (and the keyboard) up while its editor mounts.
    window.setTimeout(() => {
      if (moving.current) return;
      const el = document.activeElement;
      if (!el || !tableRef.current?.contains(el) || !parseCell(el)) setFocused(null);
    }, 0);
  };

  // ---- editing ------------------------------------------------------------------------------
  const entryOf = (activity: PlanActivity, key: string): FieldEntry | undefined => snapshot.entries.get(fieldKey(activity.id, key));
  const detailKey = detailColumnKey(plan.columns);
  const valueOf = (activity: PlanActivity, key: string) => shownValue(entryOf(activity, key), activity, key, detailKey);
  const edit = (activity: PlanActivity, key: string, value: string) => sync.edit(activity.id, key, value, storedValue(activity, key, detailKey));

  /** Moves to another cell; a rich cell opens its editor when it takes focus. */
  const go = (from: At, key: 'Tab' | 'ShiftTab' | 'Enter'): boolean => {
    const target = nextCell(from, key, { rows: rows.length, cols: columns.length });
    if (!target) return false;
    // A text cell opens its editor, which takes focus as it mounts; inputs take it at once.
    const rich = columns[target.col].kind === 'rich';
    moving.current = rich;
    setActive(rich ? { id: rows[target.row].id, col: target.col } : null);
    if (!rich) cells.current.get(cellId(target.row, target.col))?.focus();
    return true;
  };

  const onInputKey = (event: ReactKeyboardEvent, at: At) => {
    const key = event.key === 'Tab' ? (event.shiftKey ? 'ShiftTab' : 'Tab') : event.key === 'Enter' ? 'Enter' : null;
    // Enter never adds a line to a title or a number, even on the last row.
    if (key === 'Enter') event.preventDefault();
    if (key && go(at, key)) event.preventDefault();
  };

  const onRichKey = (event: KeyboardEvent, editor: Editor, at: At): boolean => {
    if (event.key === 'Escape') {
      setActive(null);
      keepClosed.current = true;
      pendingFocus.current = at;
      return true;
    }
    if (event.key === 'Tab') return go(at, event.shiftKey ? 'ShiftTab' : 'Tab');
    const plainEnter = event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
    // On a touch keyboard Return adds a line and the cell bar moves between cells (R3). With a
    // hardware keyboard Enter moves down; inside a list it continues the list.
    if (plainEnter && !touch && !editor.isActive('listItem')) return go(at, 'Enter');
    return false;
  };

  const onBarMove = (move: CellBarMove) => {
    // A text cell being opened is where the person is, even before its editor has taken focus.
    const opening = active ? rows.findIndex((row) => row.id === active.id) : -1;
    const from = opening >= 0 ? { row: opening, col: active!.col } : focused;
    if (!from) return;
    if (move === 'done') {
      moving.current = false;
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    go(from, move === 'prev' ? 'ShiftTab' : move === 'next' ? 'Tab' : 'Enter');
  };

  const register = (row: number, col: number) => (el: HTMLElement | null) => {
    if (el) cells.current.set(cellId(row, col), el);
    else cells.current.delete(cellId(row, col));
  };
  const registerHead = (key: string) => (el: HTMLTableCellElement | null) => {
    if (el) heads.current.set(key, el);
    else heads.current.delete(key);
  };

  const activeRow = active ? rows.find((row) => row.id === active.id) : undefined;
  const activeColumn = active ? columns[active.col] : undefined;

  const plannedEnd = rows.length > 0 ? rows[rows.length - 1].plannedEndMinutes : plan.serviceStartMinutes;
  const focusedColumn = focused ? columns[focused.col] : undefined;
  const focusedRow = focused ? rows[focused.row] : undefined;
  const focusedEntry = focusedColumn && focusedRow ? entryOf(focusedRow, focusedColumn.key) : undefined;

  /** A tap anywhere in a cell starts typing, not only on its text. */
  const focusCell = (at: At) => (event: ReactMouseEvent) => {
    if (event.target === event.currentTarget) cells.current.get(cellId(at.row, at.col))?.focus();
  };

  const header = (column: TableColumn) => {
    const emphasis = teamEmphasis(column, view);
    const sticky = column.kind === 'title';
    const note = column.kind === 'people' ? 'View only' : null;
    return (
      <th
        key={column.key}
        ref={registerHead(column.key)}
        scope="col"
        data-key={column.key}
        className={cx(
          sticky && 'v3-bk-sticky v3-bk-title',
          emphasis === 'hit' && 'v3-bk-hit',
          emphasis === 'dim' && 'v3-bk-dim',
          focusedColumn?.key === column.key && 'v3-bk-colf',
        )}
      >
        {column.label}
        {note ? (
          <>
            {' '}
            <span className="v3-bk-hn">{note}</span>
          </>
        ) : null}
        {emphasis === 'hit' ? <VisuallyHidden>, selected team</VisuallyHidden> : null}
      </th>
    );
  };

  const renderCell = (activity: PlanActivity, rowIndex: number, column: TableColumn) => {
    const name = activity.titleText || 'Untitled activity';
    const emphasis = teamEmphasis(column, view);
    const tone = cx(emphasis === 'hit' && 'v3-bk-hit', emphasis === 'dim' && 'v3-bk-dim');

    // Issue 322: the start time shows, muted and not editable, above the activity name.
    const startLine = (
      <span className="tc-act-time" data-start={activity.id}>
        {formatClock(activity.plannedStartMinutes)}
      </span>
    );

    if (column.kind === 'people') {
      const names = peopleNames(activity);
      return (
        <td
          key={column.key}
          className={cx('v3-bk-ro', 'v3-bk-ppl', tone)}
          onClick={readOnly ? undefined : () => setHint({ text: VIEW_ONLY_HINT.people, at: Date.now() })}
        >
          {names.length > 0 ? (
            names.join(', ')
          ) : (
            <EmptyValue label="None" />
          )}
        </td>
      );
    }

    if (readOnly) {
      if (column.kind === 'title') {
        return (
          <th scope="row" key={column.key} className="v3-bk-sticky v3-bk-title">
            {startLine}
            <div className="v3-bk-view">{activity.titleText || <span className="v3-muted">Untitled activity</span>}</div>
          </th>
        );
      }
      if (column.kind === 'minutes') {
        return (
          <td key={column.key} className="v3-bk-num">
            <div className="tc-dur">
              {activity.durationMinutes > 0 ? (
                <>
                  <span className="tc-dur-n">{durationInputText(activity.durationMinutes)}</span>
                  {/* "3:17" carries its own seconds; whole minutes read "3 min" (issue 355). */}
                  {durationInputText(activity.durationMinutes).includes(':') ? null : <span className="tc-unit">min</span>}
                </>
              ) : (
                <EmptyValue label="0 min" />
              )}
            </div>
          </td>
        );
      }
      return (
        <td key={column.key} className={cx('v3-bk-rich', tone)}>
          <div className="v3-bk-view">
            <RichTextContent value={valueOf(activity, column.key)} />
          </div>
        </td>
      );
    }

    const colIndex = column.edit!;
    const at = { row: rowIndex, col: colIndex };
    const entry = entryOf(activity, column.key);
    const mark = cellMark(entry);
    const markClass = cx(mark === 'pending' && 'v3-bk-pend', mark === 'bad' && 'v3-bk-bad');
    const markText =
      mark === 'bad' ? (entry?.state === 'conflict' ? 'Needs your decision' : 'Not saved') : mark === 'pending' ? cellSaveLabel(entry, offline) : '';
    const srMark = markText ? <VisuallyHidden>{markText}</VisuallyHidden> : null;
    // A changed-by-someone-else note under the cell; title and minutes have no editor to hold it.
    const conflictNote =
      entry?.state === 'conflict' && entry.theirs !== undefined ? (
        <ConflictNote
          fieldLabel={column.kind === 'minutes' ? 'Duration' : column.label}
          theirs={entry.theirs}
          by={entry.by}
          onKeepMine={() => sync.keepMine(entry.key)}
          onUseTheirs={() => sync.useTheirs(entry.key)}
        />
      ) : null;

    if (column.kind === 'title') {
      return (
        <th
          scope="row"
          key={column.key}
          data-cell={cellId(rowIndex, colIndex)}
          className={cx('v3-bk-sticky v3-bk-title', markClass, focused?.row === rowIndex && 'v3-bk-rowf')}
          onClick={focusCell(at)}
        >
          {startLine}
          <TitleInput
            inputRef={register(rowIndex, colIndex)}
            label={`Activity title, row ${rowIndex + 1}`}
            invalid={entry?.state === 'invalid'}
            titleText={activity.titleText}
            onFocus={() => setActive(null)}
            onChange={(text) => edit(activity, column.key, titleToStored(text))}
            onKeyDown={(event) => onInputKey(event, at)}
          />
          {srMark}
          {conflictNote}
        </th>
      );
    }
    if (column.kind === 'minutes') {
      return (
        <td key={column.key} data-cell={cellId(rowIndex, colIndex)} className={cx('v3-bk-num', markClass)} onClick={focusCell(at)}>
          <MinutesInput
            inputRef={register(rowIndex, colIndex)}
            label={`Duration, ${name}`}
            minutes={activity.durationMinutes}
            onFocus={() => setActive(null)}
            onChange={(value) => edit(activity, column.key, value)}
            onKeyDown={(event) => onInputKey(event, at)}
          />
          {srMark}
          {conflictNote}
        </td>
      );
    }
    const isActive = active?.id === activity.id && active.col === colIndex;
    const value = valueOf(activity, column.key);
    return (
      <td
        key={column.key}
        data-cell={cellId(rowIndex, colIndex)}
        className={cx('v3-bk-rich', tone, markClass, isActive && 'v3-bk-on')}
        onClick={focusCell(at)}
        onBlur={(event) => {
          const to = event.relatedTarget as Element | null;
          // Focus in the shared formatting bar or its pickers keeps the cell open.
          if (!isActive || event.currentTarget.contains(to) || to?.closest?.(`[${SHARED_BAR_ATTR}]`)) return;
          setActive((current) => (current && current.id === activity.id && current.col === colIndex ? null : current));
        }}
      >
        {isActive ? (
          <>
            <RichTextEditor
              label={`${column.label}, ${name}`}
              value={value}
              toolbar="none"
              onEditor={onEditor}
              autoFocus
              onChange={(next) => edit(activity, column.key, next)}
              onKeyDown={(event, editor) => onRichKey(event, editor, at)}
              className="v3-bk-rte"
            />
            {conflictNote}
          </>
        ) : (
          <div
            ref={register(rowIndex, colIndex)}
            role="textbox"
            aria-multiline="true"
            aria-label={`${column.label}, ${name}`}
            tabIndex={0}
            className="v3-bk-view"
            onFocus={() => {
              if (keepClosed.current) keepClosed.current = false;
              else setActive({ id: activity.id, col: colIndex });
            }}
          >
            <RichTextContent value={value} />
            {srMark}
          </div>
        )}
      </td>
    );
  };

  const nowRow = (rowIndex: number) =>
    // Before the first upcoming row; after the last row once every row is past.
    now && rows.length > 0 && now.before === rowIndex ? (
      <tr className="v3-bk-now">
        <td colSpan={table.length}>
          <span>
            <ClockIcon aria-hidden="true" className="v3-ic-s" />
            {now.text}
          </span>
        </td>
      </tr>
    ) : null;

  const width = `calc(${table.map((column) => `var(--v3-bk-${column.width})`).join(' + ')})`;

  return (
    <div className="v3-bk" ref={frameRef} data-view={view} data-kb={keyboard || undefined}>
      {readOnly ? null : <BulkFormatBar editor={editor} column={activeColumn?.label} activity={activeRow ? activeRow.titleText || 'Untitled activity' : undefined} />}
      <div className="v3-bk-pos" aria-hidden="true">
        <i ref={thumbRef} />
      </div>
      <div className="v3-bk-box">
        <div
          className="v3-bk-wrap"
          ref={wrapRef}
          role="region"
          tabIndex={-1}
          aria-label={`${readOnly ? 'Runsheet table' : 'Bulk edit'}. ${rows.length} ${rows.length === 1 ? 'activity' : 'activities'}, ${table.length} columns. Scrolls sideways.`}
          onScroll={syncScroll}
        >
          <table
            className="v3-bk-grid"
            ref={tableRef}
            aria-label={readOnly ? 'Runsheet table' : 'Bulk edit grid'}
            style={{ ['--v3-bk-w' as string]: width }}
            onFocus={onFocusIn}
            onBlur={onFocusOut}
            onInput={() => window.requestAnimationFrame?.(keepCaretInView)}
          >
            <colgroup>
              {table.map((column) => (
                <col key={column.key} className={`v3-bk-c-${column.width}`} />
              ))}
            </colgroup>
            <thead>
              <tr>{table.map(header)}</tr>
            </thead>
            <tbody>
              {rows.map((activity, rowIndex) => (
                <Fragment key={activity.id}>
                  {nowRow(rowIndex)}
                  <tr>{table.map((column) => renderCell(activity, rowIndex, column))}</tr>
                </Fragment>
              ))}
              {nowRow(rows.length)}
            </tbody>
          </table>
          <div className="v3-bk-foot">
            {onAddActivity ? (
              <Button icon={<PlusIcon aria-hidden="true" className="v3-ic" />} disabled={busy} onClick={onAddActivity}>
                Add activity
              </Button>
            ) : null}
            <span className="v3-bk-end">
              {rows.length} {rows.length === 1 ? 'activity' : 'activities'} · Planned end {formatClock(plannedEnd)}
            </span>
            {readOnly ? null : (
              <span className="v3-bk-note">Same plan as the timeline. Cells save as you type. People, songs and reordering are edited in the timeline.</span>
            )}
          </div>
        </div>
        <button type="button" className="v3-bk-more" aria-label="Show more columns" title="More columns" onClick={showMore}>
          <ChevronRightIcon aria-hidden="true" className="v3-ic" />
        </button>
      </div>
      {keyboard && focusedColumn && focusedRow ? (
        <CellBar
          ref={barRef}
          column={focusedColumn.kind === 'minutes' ? 'Duration' : focusedColumn.label}
          state={cellSaveLabel(focusedEntry, offline)}
          stateTone={cellMark(focusedEntry)}
          activity={focusedRow.titleText || 'Untitled activity'}
          bottom={inset}
          onMove={onBarMove}
        />
      ) : null}
      {hint ? <Toast>{hint.text}</Toast> : null}
    </div>
  );
}

function TitleInput({
  inputRef,
  label,
  invalid,
  titleText,
  onFocus,
  onChange,
  onKeyDown,
}: {
  inputRef: (el: HTMLTextAreaElement | null) => void;
  label: string;
  invalid: boolean;
  titleText: string;
  onFocus: () => void;
  onChange: (text: string) => void;
  onKeyDown: (event: ReactKeyboardEvent) => void;
}) {
  const [draft, setDraft] = useTitleDraft(titleText);
  const own = useRef<HTMLTextAreaElement | null>(null);
  // The cell grows with its text (browsers without field-sizing).
  useLayoutEffect(() => {
    const el = own.current;
    if (!el || (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content'))) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);
  return (
    <textarea
      ref={(el) => {
        own.current = el;
        inputRef(el);
      }}
      rows={1}
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={draft}
      onFocus={onFocus}
      onChange={(event) => {
        // A title is one line: pasted line breaks become spaces.
        const text = event.target.value.replace(/\s*\n\s*/g, ' ');
        setDraft(text);
        onChange(text);
      }}
      onKeyDown={onKeyDown}
    />
  );
}

function MinutesInput({
  inputRef,
  label,
  minutes,
  onFocus,
  onChange,
  onKeyDown,
}: {
  inputRef: (el: HTMLInputElement | null) => void;
  label: string;
  minutes: number;
  onFocus: () => void;
  /** The stored value: minutes ("3", or 197/60 for 3:17), or the text as typed while it is not valid (kept, not sent). */
  onChange: (value: string) => void;
  onKeyDown: (event: ReactKeyboardEvent) => void;
}) {
  const box = useMinutesInput(minutes, onChange);
  // Issue 322: the number, then a small muted "min" right after it ("2min"). Only the number is typed.
  // Issue 355: "3:17" takes seconds and shows no unit.
  return (
    <label className="tc-dur">
      <span className="tc-dur-size" data-v={box.draft || '0'}>
        <input
          ref={inputRef}
          aria-label={label}
          // A text keyboard: phone number pads have no ":" for "3:17".
          inputMode="text"
          autoComplete="off"
          value={box.draft}
          aria-invalid={box.invalid || undefined}
          onFocus={onFocus}
          onChange={(event) => box.type(event.target.value)}
          onBlur={box.blur}
          onKeyDown={onKeyDown}
        />
      </span>
      {box.draft.includes(':') ? null : (
        <span className="tc-unit" aria-hidden="true">
          min
        </span>
      )}
    </label>
  );
}
