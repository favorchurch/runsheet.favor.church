'use client';

import { CheckIcon, ListBulletIcon, NumberedListIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { cx } from '@/v3/ui';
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

/** A popover of swatches under its bar button: a radio group; arrows move, Enter or Space chooses. */
function SwatchPicker({
  kind,
  anchor,
  current,
  onChoose,
  onClose,
}: {
  kind: Picker;
  anchor: HTMLElement;
  current: string | null;
  onChoose: (value: string | null) => void;
  onClose: () => void;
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

  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const width = popRef.current?.offsetWidth ?? 0;
    setPos({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) });
  }, [anchor]);

  useEffect(() => refs.current[active]?.focus(), [active]);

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
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setHover(colour.label)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setActive(index)}
            onClick={() => onChoose(colour.value)}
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

function BarButton({
  label,
  pressed,
  active,
  onPress,
  children,
  popup,
  buttonRef,
}: {
  label: string;
  pressed?: boolean;
  active: boolean;
  onPress: () => void;
  children: ReactNode;
  popup?: { expanded: boolean };
  buttonRef?: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={popup || pressed === undefined ? undefined : pressed}
      aria-haspopup={popup ? 'dialog' : undefined}
      aria-expanded={popup ? popup.expanded : undefined}
      aria-disabled={!active}
      // Keeps focus and the selection in the cell, so the command applies to it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (active) onPress();
      }}
    >
      {children}
    </button>
  );
}

/**
 * The shared formatting bar of Bulk edit (issue 322, C7 and C8): always shown to editors under the
 * header, it formats whichever rich text cell is being edited with the same TipTap commands and HTML
 * schema as the in-cell bar it replaces. Inactive until a cell is open.
 */
export function BulkFormatBar({ editor, column, activity }: { editor: Editor | null; column?: string; activity?: string }) {
  const state = useFormatState(editor, { whileBlurred: true });
  const active = Boolean(editor && !editor.isDestroyed);
  const [picker, setPicker] = useState<Picker | null>(null);
  const buttons = useRef(new Map<Picker, HTMLButtonElement>());
  const scrollRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const chain = () => (editor && !editor.isDestroyed ? editor.chain().focus() : null);

  useEffect(() => {
    if (!active) setPicker(null);
  }, [active]);

  const edge = useCallback(() => {
    const scroll = scrollRef.current;
    if (!scroll || !barRef.current) return;
    barRef.current.toggleAttribute('data-end', scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 2);
  }, []);
  useLayoutEffect(() => {
    edge();
    window.addEventListener('resize', edge);
    return () => window.removeEventListener('resize', edge);
  }, [edge]);

  const closePicker = useCallback(() => {
    setPicker((current) => {
      if (current) buttons.current.get(current)?.focus();
      return null;
    });
  }, []);

  const toggle = (kind: Picker) => setPicker((current) => (current === kind ? null : kind));
  const register = (kind: Picker) => (el: HTMLButtonElement | null) => {
    if (el) buttons.current.set(kind, el);
    else buttons.current.delete(kind);
  };

  const anchor = picker ? buttons.current.get(picker) : undefined;

  return (
    <div
      ref={barRef}
      className="tc-bar"
      role="toolbar"
      aria-label="Formatting"
      aria-describedby="tc-bar-note"
      data-active={active ? '' : undefined}
      {...{ [SHARED_BAR_ATTR]: '' }}
      // A press on the bar's note or gaps keeps focus in the cell being edited.
      onMouseDown={(event) => {
        if (!(event.target as Element).closest('button')) event.preventDefault();
      }}
    >
      <div
        className="tc-bar-scroll"
        ref={scrollRef}
        onScroll={() => {
          edge();
          setPicker(null);
        }}
      >
        <div className="tc-grp">
          <BarButton label="Bold" pressed={state.bold} active={active} onPress={() => chain()?.toggleBold().run()}>
            <b>B</b>
          </BarButton>
          <BarButton label="Italic" pressed={state.italic} active={active} onPress={() => chain()?.toggleItalic().run()}>
            <i className="tc-it">I</i>
          </BarButton>
          <BarButton label="Underline" pressed={state.underline} active={active} onPress={() => chain()?.toggleUnderline().run()}>
            <u>U</u>
          </BarButton>
          <BarButton label="Strikethrough" pressed={state.strike} active={active} onPress={() => chain()?.toggleStrike().run()}>
            <s>S</s>
          </BarButton>
        </div>
        <div className="tc-grp">
          <BarButton label="Text colour" active={active} popup={{ expanded: picker === 'colour' }} buttonRef={register('colour')} onPress={() => toggle('colour')}>
            <span className="tc-ink" style={state.color ? ({ '--tc-cur': state.color } as React.CSSProperties) : undefined}>
              A<i />
            </span>
          </BarButton>
          <BarButton label="Highlight" active={active} popup={{ expanded: picker === 'highlight' }} buttonRef={register('highlight')} onPress={() => toggle('highlight')}>
            <span className="tc-hl" style={state.highlight ? ({ '--tc-cur': state.highlight } as React.CSSProperties) : undefined}>
              A
            </span>
          </BarButton>
        </div>
        <div className="tc-grp">
          <BarButton label="Bulleted list" pressed={state.bulletList} active={active} onPress={() => chain()?.toggleBulletList().run()}>
            <ListBulletIcon aria-hidden="true" className="v3-ic" />
          </BarButton>
          <BarButton label="Numbered list" pressed={state.orderedList} active={active} onPress={() => chain()?.toggleOrderedList().run()}>
            <NumberedListIcon aria-hidden="true" className="v3-ic" />
          </BarButton>
        </div>
        <div className="tc-grp">
          <BarButton label="Align left" pressed={state.align === 'left'} active={active} onPress={() => chain()?.setTextAlign('left').run()}>
            <Path d={ALIGN_LEFT} />
          </BarButton>
          <BarButton label="Align centre" pressed={state.align === 'center'} active={active} onPress={() => chain()?.setTextAlign('center').run()}>
            <Path d={ALIGN_CENTRE} />
          </BarButton>
          <BarButton label="Align right" pressed={state.align === 'right'} active={active} onPress={() => chain()?.setTextAlign('right').run()}>
            <Path d={ALIGN_RIGHT} />
          </BarButton>
        </div>
        <div className="tc-grp">
          <BarButton label="Clear formatting" active={active} onPress={() => chain()?.unsetAllMarks().clearNodes().unsetTextAlign().run()}>
            <Path d={CLEAR} />
          </BarButton>
        </div>
      </div>
      <span className="tc-bar-note" id="tc-bar-note">
        {active && column ? (
          <>
            Formatting <b>{column}</b> in <b>{activity || 'Untitled activity'}</b>
          </>
        ) : (
          'Select a cell to format its text'
        )}
      </span>
      {picker && anchor ? (
        <SwatchPicker
          kind={picker}
          anchor={anchor}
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
      ) : null}
    </div>
  );
}
