'use client';

import { CheckIcon, ListBulletIcon, NumberedListIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { keepFocus, usePress, type Press } from '@/v3/cell-bar/press';
import { cx, VisuallyHidden } from '@/v3/ui';
import { useFormatState } from './FormatBar';
import { HIGHLIGHT_COLOURS, TEXT_COLOURS, type ContentColour } from './palette';

/** Attribute on the bar and its pickers: focus moving there keeps the cell being edited open. */
export const SHARED_BAR_ATTR = 'data-v3-shared-bar';

/** One form for stored colours: TipTap may report rgb(r, g, b) for HTML it parsed. */
export function colourKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const rgb = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(value.trim());
  if (rgb) return `#${rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  return value.trim().toLowerCase();
}

const HIGHLIGHT_CHOICES: readonly ContentColour[] = HIGHLIGHT_COLOURS.map((colour) => (colour.value ? colour : { ...colour, label: 'No highlight' }));

function Path({ d }: { d: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true" className="v3-ic">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}
const ALIGN_LEFT = 'M3.75 6.75h16.5M3.75 12h9M3.75 17.25h13.5';
const ALIGN_CENTRE = 'M3.75 6.75h16.5M7.5 12h9M5.25 17.25h13.5';
const ALIGN_RIGHT = 'M3.75 6.75h16.5M11.25 12h9M6.75 17.25h13.5';
const CLEAR = 'M5.25 5.25h10.5M10.5 5.25 8.25 18.75M15 14.25l4.5 4.5m0-4.5-4.5 4.5';

type Picker = 'colour' | 'highlight';

/** Where swatches go from their button. A bar that stands clear of the selected words opens them away from the words. */
export type SwatchSide = 'up' | 'down';

/** Where the swatches of a bar open from their button. */
export interface SwatchOptions {
  side?: SwatchSide;
  /** The far edge of the selected words from the bar, for `swatchTop`. */
  clear?: number;
  /** A touch keyboard is up: the swatches take no focus, so the keyboard stays up. */
  touch?: boolean;
  /** Told where the swatches stand once placed, in viewport px: the table may move the selected words clear of them (issue 671, R3-1). */
  onPlace?: (swatch: { top: number; bottom: number }) => void;
}

/**
 * The top of the swatches. Without a side, under the button. With one, they open away from the selected words, on the
 * button's side of them; with no room there, on the other side of the words, past their far edge, `clear`; with no
 * room on either, on the side that has more.
 */
export function swatchTop(button: { top: number; bottom: number }, height: number, side?: SwatchSide, clear?: number, floor = window.innerHeight): number {
  const under = button.bottom + 4;
  if (!side) return under;
  const over = button.top - 4 - height;
  const above = side === 'up' || clear === undefined ? over : clear - 4 - height;
  const below = side === 'down' || clear === undefined ? under : Math.max(under, clear + 4);
  const fitsAbove = above >= 8;
  const fitsBelow = below + height <= floor - 8;
  if (side === 'up' ? fitsAbove : !fitsBelow && fitsAbove) return above;
  if (fitsBelow) return below;
  if (fitsAbove) return above;
  const roomAbove = above + height;
  const roomBelow = floor - below;
  return roomAbove > roomBelow ? Math.max(8, above) : below;
}

/** A popover of swatches under its bar button: a radio group; arrows move, Enter or Space chooses. */
function SwatchPicker({
  kind,
  anchor,
  current,
  onChoose,
  onClose,
  side,
  clear,
  touch,
  onPlace,
}: {
  kind: Picker;
  anchor: HTMLElement;
  current: string | null;
  onChoose: (value: string | null) => void;
  onClose: () => void;
  side?: SwatchSide;
  /** The far edge of the selected words from the bar: their bottom with the bar above them, their top with it below. */
  clear?: number;
  touch?: boolean;
  onPlace?: SwatchOptions['onPlace'];
}) {
  const title = kind === 'colour' ? 'Text colour' : 'Highlight';
  const colours = kind === 'colour' ? TEXT_COLOURS : HIGHLIGHT_CHOICES;
  const selected = Math.max(
    0,
    colours.findIndex((c) => colourKey(c.value) === colourKey(current)),
  );
  const [active, setActive] = useState(selected);
  const [hover, setHover] = useState<string | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const press = usePress();

  // Read through a ref: a callback that changes each render must not place the swatches again.
  const placed = useRef(onPlace);
  placed.current = onPlace;
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const width = popRef.current?.offsetWidth ?? 0;
    const height = popRef.current?.offsetHeight ?? 0;
    // An on-screen keyboard covers the page under the visual viewport.
    const seen = touch ? window.visualViewport : null;
    const top = swatchTop(r, height, side, clear, seen ? seen.offsetTop + seen.height : window.innerHeight);
    setPos({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) });
    placed.current?.({ top, bottom: top + height });
  }, [anchor, side, clear, touch]);

  // A touch keyboard stays up: the swatches take no focus from the cell.
  useEffect(() => {
    if (!touch) refs.current[active]?.focus();
  }, [active, touch]);

  // Beside the words a press from the keyboard goes into the swatches: they can take the focus only once placed.
  useEffect(() => {
    if (side && pos && !touch && document.activeElement === anchor) refs.current[active]?.focus();
    // Once, when they are placed: `active` has its own effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos]);

  useEffect(() => {
    const onDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [anchor, onClose]);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const count = colours.length;
    const move = (to: number) => {
      event.preventDefault();
      setActive((to + count) % count);
    };
    if (event.key === 'ArrowRight') move(active + 1);
    else if (event.key === 'ArrowLeft') move(active - 1);
    else if (event.key === 'ArrowDown') move(active + 5 < count ? active + 5 : active);
    else if (event.key === 'ArrowUp') move(active - 5 >= 0 ? active - 5 : active);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(count - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') onClose();
  };

  const now = hover ?? colours[selected]?.label ?? '';
  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label={title}
      className="v3-pop tc-pop"
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
      onKeyDown={onKeyDown}
      {...{ [SHARED_BAR_ATTR]: '' }}
    >
      <div className="tc-pop-cap">{title}</div>
      <div className="tc-sw-grid" role="radiogroup" aria-label={title}>
        {colours.map((colour, index) => (
          <button
            key={colour.label}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            className={cx('tc-sw', !colour.value && 'tc-sw-none')}
            data-kind={kind}
            aria-label={colour.label}
            title={colour.label}
            aria-checked={index === selected}
            tabIndex={index === active ? 0 : -1}
            {...press(() => onChoose(colour.value))}
            onMouseEnter={() => setHover(colour.label)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setActive(index)}
          >
            <span style={colour.value ? { background: colour.value } : undefined}>
              <CheckIcon aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>
      <div className="tc-pop-now">{now}</div>
    </div>
  );
}

export type FormatToolId = 'bold' | 'italic' | 'underline' | 'strike' | 'colour' | 'highlight' | 'bulletList' | 'orderedList' | 'left' | 'center' | 'right' | 'clear';

/** One tool of a format bar: its name, its face, whether it is pressed and what a press does. */
export interface FormatTool {
  label: string;
  face: ReactNode;
  /** For a tool that switches on and off. */
  pressed?: boolean;
  /** For a tool that opens swatches: whether they are open, and the button they hang from. */
  popup?: { expanded: boolean; anchor: (el: HTMLButtonElement | null) => void };
  run: () => void;
}

/**
 * The one set of format tools, with their commands, pressed state and swatches. Every bar that formats a cell draws its
 * buttons from it: the workspace bar, the cell menu, the small bar beside the selected words (issue 671) and the phone's
 * cell bar.
 */
export function useFormatTools(editor: Editor | null, { side, clear, touch, onPlace }: SwatchOptions = {}) {
  const state = useFormatState(editor, { whileBlurred: true });
  const active = Boolean(editor && !editor.isDestroyed);
  const [picker, setPicker] = useState<Picker | null>(null);
  const buttons = useRef(new Map<Picker, HTMLButtonElement>());

  const chain = () => (editor && !editor.isDestroyed ? editor.chain().focus() : null);

  useEffect(() => {
    if (!active) setPicker(null);
  }, [active]);

  const closePicker = useCallback(() => {
    setPicker((current) => {
      if (current && !touch) buttons.current.get(current)?.focus();
      return null;
    });
  }, [touch]);
  /** Shuts the swatches and leaves the focus where it is: what they hung from has moved. */
  const dismiss = useCallback(() => setPicker(null), []);

  const popup = (kind: Picker) => ({
    expanded: picker === kind,
    anchor: (el: HTMLButtonElement | null) => {
      if (el) buttons.current.set(kind, el);
      else buttons.current.delete(kind);
    },
  });
  const toggle = (kind: Picker) => () => setPicker((current) => (current === kind ? null : kind));
  const align = (to: 'left' | 'center' | 'right', label: string, d: string): FormatTool => ({ label, pressed: state.align === to, face: <Path d={d} />, run: () => chain()?.setTextAlign(to).run() });

  const tools: Record<FormatToolId, FormatTool> = {
    bold: { label: 'Bold', pressed: state.bold, face: <b>B</b>, run: () => chain()?.toggleBold().run() },
    italic: { label: 'Italic', pressed: state.italic, face: <i className="tc-it">I</i>, run: () => chain()?.toggleItalic().run() },
    underline: { label: 'Underline', pressed: state.underline, face: <u>U</u>, run: () => chain()?.toggleUnderline().run() },
    strike: { label: 'Strikethrough', pressed: state.strike, face: <s>S</s>, run: () => chain()?.toggleStrike().run() },
    colour: {
      label: 'Text colour',
      popup: popup('colour'),
      face: (
        <span className="tc-ink" style={state.color ? ({ '--tc-cur': state.color } as React.CSSProperties) : undefined}>
          A<i />
        </span>
      ),
      run: toggle('colour'),
    },
    highlight: {
      label: 'Highlight',
      popup: popup('highlight'),
      face: (
        <span className="tc-hl" style={state.highlight ? ({ '--tc-cur': state.highlight } as React.CSSProperties) : undefined}>
          A
        </span>
      ),
      run: toggle('highlight'),
    },
    bulletList: { label: 'Bulleted list', pressed: state.bulletList, face: <ListBulletIcon aria-hidden="true" className="v3-ic" />, run: () => chain()?.toggleBulletList().run() },
    orderedList: { label: 'Numbered list', pressed: state.orderedList, face: <NumberedListIcon aria-hidden="true" className="v3-ic" />, run: () => chain()?.toggleOrderedList().run() },
    left: align('left', 'Align left', ALIGN_LEFT),
    center: align('center', 'Align centre', ALIGN_CENTRE),
    right: align('right', 'Align right', ALIGN_RIGHT),
    clear: { label: 'Clear formatting', face: <Path d={CLEAR} />, run: () => chain()?.unsetAllMarks().clearNodes().unsetTextAlign().run() },
  };

  const anchor = picker ? buttons.current.get(picker) : undefined;
  const swatches =
    picker && anchor ? (
      <SwatchPicker
        kind={picker}
        anchor={anchor}
        side={side}
        clear={clear}
        touch={touch}
        onPlace={onPlace}
        current={picker === 'colour' ? state.color : state.highlight}
        onClose={closePicker}
        onChoose={(value) => {
          const c = chain();
          if (c) {
            if (picker === 'colour') (value ? c.setColor(value) : c.unsetColor()).run();
            else (value ? c.setBackgroundColor(value) : c.unsetBackgroundColor()).run();
          }
          setPicker(null);
        }}
      />
    ) : null;

  return { tools, swatches, dismiss, close: closePicker };
}

/** The button of one format tool. A press keeps the focus and the selection in the cell, so the command applies to it. */
export function FormatToolButton({ tool, active = true, tabIndex, press }: { tool: FormatTool; active?: boolean; tabIndex?: number; press?: Press }) {
  const run = () => {
    if (active) tool.run();
  };
  return (
    <button
      ref={tool.popup?.anchor}
      type="button"
      tabIndex={tabIndex}
      aria-label={tool.label}
      title={tool.label}
      aria-pressed={tool.pressed}
      aria-haspopup={tool.popup ? 'dialog' : undefined}
      aria-expanded={tool.popup?.expanded}
      aria-disabled={!active}
      {...(press ? press(run) : { onMouseDown: keepFocus, onClick: run })}
    >
      {tool.face}
    </button>
  );
}

/** The groups of the Bulk edit bar, in order. */
const BAR_GROUPS: readonly (readonly FormatToolId[])[] = [
  ['bold', 'italic', 'underline', 'strike'],
  ['colour', 'highlight'],
  ['bulletList', 'orderedList'],
  ['left', 'center', 'right'],
  ['clear'],
];

/**
 * The shared format tools of Bulk edit (issue 322, C7 and C8): they format whichever rich text cell is being
 * edited with the same TipTap commands and HTML schema as the in-cell bar they replace. Issue 351 (B2) moves them
 * into the workspace bar, where they show only while a text cell is open; the cell is open before its editor is
 * up, so for that moment the buttons wait.
 */
export function BulkFormatBar({ editor, column, activity }: { editor: Editor | null; column?: string; activity?: string }) {
  const { tools, swatches, dismiss } = useFormatTools(editor);
  const active = Boolean(editor && !editor.isDestroyed);
  const barRef = useRef<HTMLDivElement>(null);

  // The workspace bar scrolls its tools sideways; a picker open under a button that moved would point at nothing.
  const open = swatches !== null;
  useEffect(() => {
    const row = barRef.current?.parentElement;
    if (!open || !row) return;
    row.addEventListener('scroll', dismiss);
    return () => row.removeEventListener('scroll', dismiss);
  }, [open, dismiss]);

  return (
    <div
      ref={barRef}
      className="tc-bar"
      role="toolbar"
      aria-label="Formatting"
      aria-describedby="tc-bar-note"
      {...{ [SHARED_BAR_ATTR]: '' }}
      // A press on the bar's gaps keeps focus in the cell being edited.
      onMouseDown={(event) => {
        if (!(event.target as Element).closest('button')) event.preventDefault();
      }}
    >
      <div className="tc-bar-scroll">
        {BAR_GROUPS.map((group) => (
          <div key={group[0]} className="tc-grp">
            {group.map((id) => (
              <FormatToolButton key={id} tool={tools[id]} active={active} />
            ))}
          </div>
        ))}
      </div>
      <VisuallyHidden id="tc-bar-note">
        Formatting {column} in {activity || 'Untitled activity'}
      </VisuallyHidden>
      {swatches}
    </div>
  );
}
