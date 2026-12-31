'use client';

import { EllipsisHorizontalIcon, ListBulletIcon, NumberedListIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { cx, Menu, type MenuItem } from '@/v3/ui';
import { HIGHLIGHT_COLOURS, TEXT_COLOURS, type ContentColour } from './palette';

interface FormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  bulletList: boolean;
  orderedList: boolean;
  align: 'left' | 'center' | 'right' | null;
  color: string | null;
  highlight: string | null;
}

const EMPTY: FormatState = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  bulletList: false,
  orderedList: false,
  align: null,
  color: null,
  highlight: null,
};

const sameState = (a: FormatState, b: FormatState) => (Object.keys(EMPTY) as (keyof FormatState)[]).every((key) => a[key] === b[key]);

/** Reads the marks at the selection; follows the editor's own events and ignores a destroyed one. */
export function useFormatState(editor: Editor | null, options: { whileBlurred?: boolean } = {}): FormatState {
  const whileBlurred = options.whileBlurred ?? false;
  const [state, replaceState] = useState<FormatState>(EMPTY);
  useEffect(() => {
    // Every key press is a transaction. One that changes nothing here keeps the old object, so nothing draws again:
    // a new object each time made very fast typing throw "Maximum update depth exceeded" (issue 556).
    const setState = (next: FormatState) => replaceState((now) => (sameState(now, next) ? now : next));
    if (!editor) {
      setState(EMPTY);
      return;
    }
    const read = () => {
      if (editor.isDestroyed) return;
      // Pressed states describe the selection being edited; an unfocused field shows none.
      if (!editor.isFocused && !whileBlurred) {
        setState(EMPTY);
        return;
      }
      const style = editor.getAttributes('textStyle');
      setState({
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        underline: editor.isActive('underline'),
        strike: editor.isActive('strike'),
        bulletList: editor.isActive('bulletList'),
        orderedList: editor.isActive('orderedList'),
        align: editor.isActive({ textAlign: 'center' }) ? 'center' : editor.isActive({ textAlign: 'right' }) ? 'right' : editor.isActive({ textAlign: 'left' }) ? 'left' : null,
        color: typeof style.color === 'string' ? style.color : null,
        highlight: typeof style.backgroundColor === 'string' ? style.backgroundColor : null,
      });
    };
    read();
    editor.on('transaction', read);
    editor.on('selectionUpdate', read);
    editor.on('focus', read);
    editor.on('blur', read);
    return () => {
      editor.off('transaction', read);
      editor.off('selectionUpdate', read);
      editor.off('focus', read);
      editor.off('blur', read);
    };
  }, [editor, whileBlurred]);
  return state;
}

function BarButton({ label, pressed, disabled, onPress, children }: { label: string; pressed: boolean; disabled: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      // Keeps the selection in the editor, so the command applies to it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

/** A small radio menu of colour swatches, opened from More. Arrow keys move, Escape closes. */
function ColourMenu({
  label,
  colours,
  current,
  onChoose,
  onClose,
}: {
  label: string;
  colours: readonly ContentColour[];
  current: string | null;
  onChoose: (value: string | null) => void;
  onClose: () => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [active, setActive] = useState(() => Math.max(0, colours.findIndex((c) => c.value === current)));
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => refs.current[active]?.focus(), [active]);
  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [onClose]);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const count = colours.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      setActive((i) => (i + 1) % count);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      setActive((i) => (i - 1 + count) % count);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActive(count - 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') {
      onClose();
    }
  };

  return (
    <div ref={wrapRef} role="menu" aria-label={label} className="v3-pop v3-pop-start v3-fmt-colours" onKeyDown={onKeyDown}>
      <div className="v3-pop-cap" role="presentation">
        {label}
      </div>
      {colours.map((colour, index) => (
        <button
          key={colour.label}
          ref={(el) => {
            refs.current[index] = el;
          }}
          type="button"
          role="menuitemradio"
          aria-checked={colour.value === current}
          tabIndex={index === active ? 0 : -1}
          className="v3-opt"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChoose(colour.value)}
          onFocus={() => setActive(index)}
        >
          <span aria-hidden="true" className={cx('v3-swatch', !colour.value && 'v3-swatch-none')} style={colour.value ? { backgroundColor: colour.value } : undefined} />
          <span>{colour.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The formatting bar (SPEC "Editing"): bold, italic, underline, strikethrough and bulleted list, with
 * numbered list, text colour, highlight, alignment and clear formatting under More. Disabled until an
 * editor is ready.
 */
export function FormatBar({ editor }: { editor: Editor | null }) {
  const state = useFormatState(editor);
  const [picker, setPicker] = useState<'text' | 'highlight' | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const disabled = !editor;

  const chain = () => (editor && !editor.isDestroyed ? editor.chain().focus() : null);
  const closePicker = () => {
    setPicker(null);
    rowRef.current?.querySelector<HTMLButtonElement>('[aria-label="More formatting"]')?.focus();
  };

  const more: MenuItem[] = [
    { id: 'ol', label: 'Numbered list', icon: <NumberedListIcon aria-hidden="true" className="v3-ic" />, selected: state.orderedList, onSelect: () => chain()?.toggleOrderedList().run() },
    { id: 'colour', label: 'Text colour', onSelect: () => setPicker('text'), separatorBefore: true },
    { id: 'highlight', label: 'Highlight', onSelect: () => setPicker('highlight') },
    { id: 'left', label: 'Align left', selected: state.align === 'left', onSelect: () => chain()?.setTextAlign('left').run(), separatorBefore: true },
    { id: 'center', label: 'Align centre', selected: state.align === 'center', onSelect: () => chain()?.setTextAlign('center').run() },
    { id: 'right', label: 'Align right', selected: state.align === 'right', onSelect: () => chain()?.setTextAlign('right').run() },
    { id: 'clear', label: 'Clear formatting', onSelect: () => chain()?.unsetAllMarks().clearNodes().unsetTextAlign().run(), separatorBefore: true },
  ];

  return (
    <div className="v3-fmt" ref={rowRef} data-v3-format-bar="">
      <div role="toolbar" aria-label="Formatting" className="v3-fmt-row">
        <div className="v3-seg v3-fmt-seg">
          <BarButton label="Bold" pressed={state.bold} disabled={disabled} onPress={() => chain()?.toggleBold().run()}>
            <b>B</b>
          </BarButton>
          <BarButton label="Italic" pressed={state.italic} disabled={disabled} onPress={() => chain()?.toggleItalic().run()}>
            <i>I</i>
          </BarButton>
          <BarButton label="Underline" pressed={state.underline} disabled={disabled} onPress={() => chain()?.toggleUnderline().run()}>
            <u>U</u>
          </BarButton>
          <BarButton label="Strikethrough" pressed={state.strike} disabled={disabled} onPress={() => chain()?.toggleStrike().run()}>
            <s>S</s>
          </BarButton>
          <BarButton label="Bulleted list" pressed={state.bulletList} disabled={disabled} onPress={() => chain()?.toggleBulletList().run()}>
            <ListBulletIcon aria-hidden="true" className="v3-ic" />
          </BarButton>
        </div>
        <Menu
          label="More formatting"
          trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />}
          triggerClassName="v3-fmt-more"
          placement="start"
          items={disabled ? [] : more}
        />
      </div>
      {picker === 'text' ? (
        <ColourMenu
          label="Text colour"
          colours={TEXT_COLOURS}
          current={state.color}
          onClose={closePicker}
          onChoose={(value) => {
            const c = chain();
            if (c) (value ? c.setColor(value) : c.unsetColor()).run();
            setPicker(null);
          }}
        />
      ) : null}
      {picker === 'highlight' ? (
        <ColourMenu
          label="Highlight"
          colours={HIGHLIGHT_COLOURS}
          current={state.highlight}
          onClose={closePicker}
          onChoose={(value) => {
            const c = chain();
            if (c) (value ? c.setBackgroundColor(value) : c.unsetBackgroundColor()).run();
            setPicker(null);
          }}
        />
      ) : null}
    </div>
  );
}
