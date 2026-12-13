'use client';

import { PlusIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { RichTextContent } from '@/components/runsheet/RichTextContent';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { ConflictNote } from '@/v3/editor/ConflictNote';
import { RichTextEditor } from '@/v3/editor/RichTextEditor';
import { fieldKey, needsAttention, type FieldEntry, type FieldSync, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { detailColumnKey, shownValue, storedValue } from '@/v3/sync/overlay';
import { useMinutesDraft, useTitleDraft } from '@/v3/sync/useDrafts';
import { minutesToStored, parseMinutes, titleToStored } from '@/v3/sync/values';
import { Button, cx, VisuallyHidden } from '@/v3/ui';
import { formatClock, peopleNames } from '@/v3/workspace/model';

export interface BulkGridProps {
  /** Every activity as shown, local values included. */
  rows: readonly PlanActivity[];
  plan: Pick<ServicePlan, 'columns' | 'serviceStartMinutes'>;
  snapshot: FieldSyncSnapshot;
  sync: Pick<FieldSync, 'edit' | 'keepMine' | 'useTheirs'>;
  onAddActivity?: () => void;
  busy?: boolean;
}

interface GridColumn {
  key: string;
  label: string;
  kind: 'title' | 'minutes' | 'rich';
}

/** The editable columns in order: activity, minutes, then detail and each team note. */
export function gridColumns(plan: Pick<ServicePlan, 'columns'>): GridColumn[] {
  const detailKey = detailColumnKey(plan.columns);
  const rich = plan.columns.filter((column) => column.kind === 'richText');
  rich.sort((a, b) => Number(b.key === detailKey) - Number(a.key === detailKey));
  return [
    { key: TITLE_FIELD_KEY, label: 'Activity', kind: 'title' },
    { key: DURATION_FIELD_KEY, label: 'Min', kind: 'minutes' },
    ...rich.map((column) => ({ key: column.key, label: column.key === detailKey ? 'Detail' : column.name, kind: 'rich' as const })),
  ];
}

/**
 * Where Tab, Shift+Tab and Enter go from a cell (SPEC "Editing": Tab moves across, Enter moves down).
 * Tab wraps to the next row; null when the move would leave the grid.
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

const cellId = (row: number, col: number) => `${row}:${col}`;

/**
 * Bulk edit (SPEC "Editing", D07, D08): the same plan as a grid, for planners at 900 and wider. The
 * activity column is sticky; start and people are read here and edited in the timeline. Cells save as
 * you type through the same engine as the editor, so switching back to the timeline keeps everything.
 * A cell that did not save is tinted and says so.
 */
export function BulkGrid({ rows, plan, snapshot, sync, onAddActivity, busy }: BulkGridProps) {
  const columns = gridColumns(plan);
  const cells = useRef(new Map<string, HTMLElement>());
  const [active, setActive] = useState<{ row: number; col: number } | null>(null);
  const pendingFocus = useRef<{ row: number; col: number } | null>(null);
  /** Escape hands focus back to the cell without opening its editor again. */
  const keepClosed = useRef(false);

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    cells.current.get(cellId(target.row, target.col))?.focus();
  });

  const entryOf = (activity: PlanActivity, key: string): FieldEntry | undefined => snapshot.entries.get(fieldKey(activity.id, key));
  const detailKey = detailColumnKey(plan.columns);
  const valueOf = (activity: PlanActivity, key: string) => shownValue(entryOf(activity, key), activity, key, detailKey);
  const edit = (activity: PlanActivity, key: string, value: string) => sync.edit(activity.id, key, value, storedValue(activity, key, detailKey));

  /** Moves to another cell; a rich cell opens its editor when it takes focus. */
  const go = (from: { row: number; col: number }, key: 'Tab' | 'ShiftTab' | 'Enter'): boolean => {
    const target = nextCell(from, key, { rows: rows.length, cols: columns.length });
    if (!target) return false;
    // A text cell opens its editor, which takes focus as it mounts; inputs take it at once.
    const rich = columns[target.col].kind === 'rich';
    setActive(rich ? target : null);
    if (!rich) cells.current.get(cellId(target.row, target.col))?.focus();
    return true;
  };

  const onInputKey = (event: ReactKeyboardEvent, at: { row: number; col: number }) => {
    const key = event.key === 'Tab' ? (event.shiftKey ? 'ShiftTab' : 'Tab') : event.key === 'Enter' ? 'Enter' : null;
    // Enter never adds a line to a title or a number, even on the last row.
    if (key === 'Enter') event.preventDefault();
    if (key && go(at, key)) event.preventDefault();
  };

  const onRichKey = (event: KeyboardEvent, editor: Editor, at: { row: number; col: number }): boolean => {
    if (event.key === 'Escape') {
      setActive(null);
      keepClosed.current = true;
      pendingFocus.current = at;
      return true;
    }
    if (event.key === 'Tab') return go(at, event.shiftKey ? 'ShiftTab' : 'Tab');
    const plainEnter = event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
    // Inside a list, Enter continues the list; Shift+Enter is a line break.
    if (plainEnter && !editor.isActive('listItem')) return go(at, 'Enter');
    return false;
  };

  const register = (row: number, col: number) => (el: HTMLElement | null) => {
    if (el) cells.current.set(cellId(row, col), el);
    else cells.current.delete(cellId(row, col));
  };

  const plannedEnd = rows.length > 0 ? rows[rows.length - 1].plannedEndMinutes : plan.serviceStartMinutes;

  return (
    <div className="v3-bk">
      <div className="v3-bk-wrap">
        <table className="v3-bk-grid">
          <thead>
            <tr>
              <th scope="col" className="v3-bk-sticky v3-bk-title">
                Activity
              </th>
              <th scope="col">Start</th>
              <th scope="col">Min</th>
              <th scope="col" className="v3-bk-ppl">
                People
              </th>
              {columns
                .filter((c) => c.kind === 'rich')
                .map((c) => (
                  <th key={c.key} scope="col" className="v3-bk-rich">
                    {c.label}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((activity, rowIndex) => {
              const name = activity.titleText || 'Untitled activity';
              const names = peopleNames(activity);
              const cell = (colIndex: number) => {
                const column = columns[colIndex];
                const entry = entryOf(activity, column.key);
                const bad = needsAttention(entry);
                const at = { row: rowIndex, col: colIndex };
                const mark = bad ? <VisuallyHidden>{entry?.state === 'conflict' ? 'Needs your decision' : 'Not saved'}</VisuallyHidden> : null;
                // A changed-by-someone-else note under the cell; title and minutes have no editor to hold it.
                const conflictNote =
                  entry?.state === 'conflict' && entry.theirs !== undefined ? (
                    <ConflictNote
                      fieldLabel={column.kind === 'minutes' ? 'Minutes' : column.label}
                      theirs={entry.theirs}
                      by={entry.by}
                      onKeepMine={() => sync.keepMine(entry.key)}
                      onUseTheirs={() => sync.useTheirs(entry.key)}
                    />
                  ) : null;

                if (column.kind === 'title') {
                  return (
                    <th scope="row" key={column.key} className={cx('v3-bk-sticky v3-bk-title', bad && 'v3-bk-bad')}>
                      <TitleInput
                        inputRef={register(rowIndex, colIndex)}
                        label={`Activity title, row ${rowIndex + 1}`}
                        invalid={entry?.state === 'invalid'}
                        titleText={activity.titleText}
                        onFocus={() => setActive(null)}
                        onChange={(text) => edit(activity, column.key, titleToStored(text))}
                        onKeyDown={(event) => onInputKey(event, at)}
                      />
                      {mark}
                      {conflictNote}
                    </th>
                  );
                }
                if (column.kind === 'minutes') {
                  return (
                    <td key={column.key} className={cx('v3-bk-num', bad && 'v3-bk-bad')}>
                      <MinutesInput
                        inputRef={register(rowIndex, colIndex)}
                        label={`Minutes, ${name}`}
                        minutes={activity.durationMinutes}
                        onFocus={() => setActive(null)}
                        onChange={(value) => edit(activity, column.key, value)}
                        onKeyDown={(event) => onInputKey(event, at)}
                      />
                      {mark}
                      {conflictNote}
                    </td>
                  );
                }
                const isActive = active?.row === rowIndex && active.col === colIndex;
                const value = valueOf(activity, column.key);
                return (
                  <td
                    key={column.key}
                    className={cx('v3-bk-rich', bad && 'v3-bk-bad', isActive && 'v3-bk-on')}
                    onBlur={(event) => {
                      if (!isActive || event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                      setActive((current) => (current && current.row === rowIndex && current.col === colIndex ? null : current));
                    }}
                  >
                    {isActive ? (
                      <>
                        <RichTextEditor
                          label={`${column.label}, ${name}`}
                          value={value}
                          toolbar="always"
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
                          else setActive(at);
                        }}
                      >
                        <RichTextContent value={value} />
                        {mark}
                      </div>
                    )}
                  </td>
                );
              };
              return (
                <tr key={activity.id}>
                  {cell(0)}
                  <td className="v3-bk-ro">{formatClock(activity.plannedStartMinutes)}</td>
                  {cell(1)}
                  <td className="v3-bk-ro v3-bk-ppl">{names.length > 0 ? names.join(', ') : <span className="v3-muted">None</span>}</td>
                  {columns.slice(2).map((_, i) => cell(i + 2))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="v3-bk-foot">
        {onAddActivity ? (
          <Button icon={<PlusIcon aria-hidden="true" className="v3-ic" />} disabled={busy} onClick={onAddActivity}>
            Add activity
          </Button>
        ) : null}
        <span>
          {rows.length} {rows.length === 1 ? 'activity' : 'activities'} · Planned end {formatClock(plannedEnd)}
        </span>
        <span>Same plan as the timeline. Cells save as you type. People, songs and reordering are edited in the timeline.</span>
      </div>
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
  return (
    <textarea
      ref={inputRef}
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
  /** The stored value: whole minutes, or the text as typed while it is not a valid number (kept, not sent). */
  onChange: (value: string) => void;
  onKeyDown: (event: ReactKeyboardEvent) => void;
}) {
  const [draft, setDraft] = useMinutesDraft(minutes);
  return (
    <input
      ref={inputRef}
      aria-label={label}
      inputMode="numeric"
      value={draft}
      aria-invalid={parseMinutes(draft) === null || undefined}
      onFocus={onFocus}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(minutesToStored(event.target.value));
      }}
      onBlur={() => {
        // Leaving an invalid entry puts back the last good duration, on screen and in the save.
        if (parseMinutes(draft) === null) onChange(String(minutes));
        setDraft(String(minutes));
      }}
      onKeyDown={onKeyDown}
    />
  );
}
