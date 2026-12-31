'use client';

/**
 * Issue 671 design prototype: select many cells, act on the block, and format the words selected in an open cell.
 * Mock only. It sits on the real table (BulkGrid) and reaches it through `api`. Nothing here is production code.
 */
import { ClipboardIcon, DocumentDuplicateIcon, EllipsisHorizontalIcon, LinkIcon, ListBulletIcon, NumberedListIcon, ScissorsIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { durationToStored } from '@/lib/v3/plan/duration';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { parseDuration } from '@/v3/bulk/cells';
import { textToRich } from '@/v3/bulk/menu/clipboard';
import { placeMenu } from '@/v3/bulk/menu/placement';
import { withPerson } from '@/v3/bulk/people/peopleModel';
import { stickyBottom } from '@/v3/bulk/stickyTop';
import { BulkFormatBar, SHARED_BAR_ATTR, SwatchPicker } from '@/v3/editor/BulkFormatBar';
import { useFormatState } from '@/v3/editor/FormatBar';
import { RichTextEditor } from '@/v3/editor/RichTextEditor';
import { titleToStored } from '@/v3/sync/values';
import { blockHtml, blockTsv, matchPerson, matchSong, readClip, takeCell, type Block } from './block';
import { p671 } from './flags';

type At = { row: number; col: number };
type Ref = { id: number; col: number };
type Rng = { a: Ref; f: Ref };
type Rect = { r0: number; r1: number; c0: number; c1: number };
interface Check {
  cid: number;
  id: number;
  col: number;
  key: string;
  kind: 'person' | 'song';
  typed: string;
  candidates: Array<{ label: string; value: any }>;
}

const ck = (row: number, col: number) => row + ':' + col;
const parseCell = (el: Element | null): At | null => {
  const id = el?.closest?.('[data-cell]')?.getAttribute('data-cell');
  if (!id) return null;
  const [row, col] = id.split(':').map(Number);
  return { row, col };
};
const keep = (event: { preventDefault: () => void }) => event.preventDefault();
const coarse = () => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || new URLSearchParams(location.search).get('touch') === '1' || p671().kb > 0);
let seq = 1;
/** What was last copied here: it outlives a switch to another service of the day. */
/** What outlives a switch to another service of the day: the copied block, and each service's names still to check (they wait with its unsaved changes, issue 670). */
const held: { block: Block | null; checks: Map<string, Check[]> } = { block: null, checks: new Map() };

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

/** One editor that stands for many: a format command goes to every selected text cell, the same way in each. */
function manyEditors(editors: Editor[], done: () => void): Editor {
  const all = (name: any, attrs?: any) => editors.every((e) => e.isActive(name, attrs));
  const run = (calls: Array<[string, any[]]>) => {
    const plan = calls
      .filter(([name]) => name !== 'focus')
      .map(([name, args]): [string, any[], string | null] => {
        const mark = /^toggle(Bold|Italic|Underline|Strike)$/.exec(name);
        // A block goes one way: on, unless every cell has it already.
        if (mark) return [(all(mark[1].toLowerCase()) ? 'unset' : 'set') + mark[1], [], null];
        if (name === 'toggleBulletList') return [name, args, all('bulletList') ? null : 'bulletList'];
        if (name === 'toggleOrderedList') return [name, args, all('orderedList') ? null : 'orderedList'];
        return [name, args, null];
      });
    for (const editor of editors) {
      let chain: any = editor.chain().selectAll();
      for (const [name, args, skipWhen] of plan) if (!skipWhen || !editor.isActive(skipWhen)) chain = chain[name](...args);
      chain.run();
    }
    done();
  };
  const chain = () => {
    const calls: Array<[string, any[]]> = [];
    const proxy: any = new Proxy(
      {},
      {
        get: (_t, prop: string) =>
          prop === 'run'
            ? () => (run(calls), true)
            : (...args: any[]) => {
                calls.push([prop, args]);
                return proxy;
              },
      },
    );
    return proxy;
  };
  return new Proxy(editors[0], {
    get(target: any, prop: string) {
      if (prop === 'chain') return chain;
      if (prop === 'isActive') return all;
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as Editor;
}

/** A copy of each selected text cell that takes commands and no typing, as the cell menu keeps one for its cell. */
function FormatHost({ cells, onReady, onChange }: { cells: Array<{ id: number; key: string; value: string }>; onReady: (editors: Editor[] | null) => void; onChange: (id: number, key: string, value: string) => void }) {
  const editors = useRef(new Map<string, Editor>());
  const setters = useRef(new Map<string, (editor: Editor | null) => void>());
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const want = cells.map((c) => c.id + ':' + c.key).join();
  const wantRef = useRef(want);
  wantRef.current = want;
  const told = useRef('');
  const report = () => {
    const keys = wantRef.current ? wantRef.current.split(',') : [];
    const list = keys.map((k) => editors.current.get(k));
    const ready = list.length > 0 && list.every((e) => e && !e.isDestroyed);
    const sig = ready ? list.map((e: any) => (e.__p671 ??= seq++)).join() : '';
    if (sig === told.current) return;
    told.current = sig;
    onReadyRef.current(ready ? (list as Editor[]) : null);
  };
  const setterFor = (k: string) => {
    let set = setters.current.get(k);
    if (!set) {
      set = (editor) => {
        if (editor) editors.current.set(k, editor);
        else editors.current.delete(k);
        report();
      };
      setters.current.set(k, set);
    }
    return set;
  };
  // All of each cell is what a command acts on, and what the pressed states read.
  useEffect(() => {
    for (const editor of editors.current.values()) {
      if (editor.isDestroyed) continue;
      const { from, to } = editor.state.selection;
      if (from > 1 || to < editor.state.doc.content.size - 1) editor.commands.selectAll();
    }
    report();
  });
  useEffect(() => () => onReadyRef.current(null), []);
  return (
    <div className="v3-bk-msrc" aria-hidden="true">
      {cells.map((cell) => (
        <RichTextEditor key={cell.id + ':' + cell.key} label="Selected cell" value={cell.value} toolbar="none" editable={false} onEditor={setterFor(cell.id + ':' + cell.key)} onChange={(next) => onChange(cell.id, cell.key, next)} />
      ))}
    </div>
  );
}

function ToolButton({ label, pressed, onPress, children, btnRef, popup }: { label: string; pressed?: boolean; onPress: () => void; children: ReactNode; btnRef?: (el: HTMLButtonElement | null) => void; popup?: boolean }) {
  return (
    <button ref={btnRef} type="button" aria-label={label} title={label} aria-pressed={popup ? undefined : pressed} aria-expanded={popup ? pressed : undefined} onMouseDown={keep} onPointerDown={keep} onClick={onPress}>
      {children}
    </button>
  );
}

/**
 * The tools of the small formatting bar, in its two forms: beside the selected words (mouse), and in the cell bar
 * above the on-screen keyboard (touch). First: bold, text colour, the two lists and Attach link. Then the rest.
 */
function useWordTools(editor: Editor | null, link: { open: boolean; toggle: () => void }) {
  const state = useFormatState(editor, { whileBlurred: true });
  const [picker, setPicker] = useState<'colour' | 'highlight' | null>(null);
  const anchors = useRef(new Map<string, HTMLButtonElement>());
  const chain = () => (editor && !editor.isDestroyed ? editor.chain().focus() : null);
  const reg = (kind: string) => (el: HTMLButtonElement | null) => {
    if (el) anchors.current.set(kind, el);
    else anchors.current.delete(kind);
  };
  const first = (
    <>
      <ToolButton label="Bold" pressed={state.bold} onPress={() => chain()?.toggleBold().run()}>
        <b>B</b>
      </ToolButton>
      <ToolButton label="Text colour" popup pressed={picker === 'colour'} btnRef={reg('colour')} onPress={() => setPicker((p) => (p === 'colour' ? null : 'colour'))}>
        <span className="tc-ink" style={state.color ? ({ '--tc-cur': state.color } as React.CSSProperties) : undefined}>
          A<i />
        </span>
      </ToolButton>
      <ToolButton label="Bulleted list" pressed={state.bulletList} onPress={() => chain()?.toggleBulletList().run()}>
        <ListBulletIcon aria-hidden="true" className="v3-ic" />
      </ToolButton>
      <ToolButton label="Numbered list" pressed={state.orderedList} onPress={() => chain()?.toggleOrderedList().run()}>
        <NumberedListIcon aria-hidden="true" className="v3-ic" />
      </ToolButton>
      <ToolButton label="Attach link" pressed={link.open} onPress={link.toggle}>
        <LinkIcon aria-hidden="true" className="v3-ic" />
      </ToolButton>
    </>
  );
  const rest = (
    <>
      <ToolButton label="Italic" pressed={state.italic} onPress={() => chain()?.toggleItalic().run()}>
        <i className="tc-it">I</i>
      </ToolButton>
      <ToolButton label="Underline" pressed={state.underline} onPress={() => chain()?.toggleUnderline().run()}>
        <u>U</u>
      </ToolButton>
      <ToolButton label="Strikethrough" pressed={state.strike} onPress={() => chain()?.toggleStrike().run()}>
        <s>S</s>
      </ToolButton>
      <ToolButton label="Highlight" popup pressed={picker === 'highlight'} btnRef={reg('highlight')} onPress={() => setPicker((p) => (p === 'highlight' ? null : 'highlight'))}>
        <span className="tc-hl" style={state.highlight ? ({ '--tc-cur': state.highlight } as React.CSSProperties) : undefined}>
          A
        </span>
      </ToolButton>
      <ToolButton label="Align left" pressed={state.align === 'left'} onPress={() => chain()?.setTextAlign('left').run()}>
        <Path d={ALIGN_LEFT} />
      </ToolButton>
      <ToolButton label="Align centre" pressed={state.align === 'center'} onPress={() => chain()?.setTextAlign('center').run()}>
        <Path d={ALIGN_CENTRE} />
      </ToolButton>
      <ToolButton label="Align right" pressed={state.align === 'right'} onPress={() => chain()?.setTextAlign('right').run()}>
        <Path d={ALIGN_RIGHT} />
      </ToolButton>
      <ToolButton label="Clear formatting" onPress={() => chain()?.unsetAllMarks().clearNodes().unsetTextAlign().run()}>
        <Path d={CLEAR} />
      </ToolButton>
    </>
  );
  const anchor = picker ? anchors.current.get(picker) : undefined;
  const pick =
    picker && anchor ? (
      <SwatchPicker
        kind={picker}
        anchor={anchor}
        current={picker === 'colour' ? state.color : state.highlight}
        onClose={() => setPicker(null)}
        onChoose={(value: string | null) => {
          const c: any = chain();
          if (c) {
            if (picker === 'colour') (value ? c.setColor(value) : c.unsetColor()).run();
            else (value ? c.setBackgroundColor(value) : c.unsetBackgroundColor()).run();
          }
          setPicker(null);
        }}
      />
    ) : null;
  return { first, rest, pick, closePicker: () => setPicker(null) };
}

/** Where the selected words are, when words of this editor are selected. */
function useSelectedWords(editor: Editor | null, on: boolean): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!on || !editor || editor.isDestroyed) {
      setRect(null);
      return;
    }
    let down = false;
    const read = () => {
      const dom = editor.isDestroyed ? null : (editor.view.dom as HTMLElement);
      const { from, to, empty } = editor.isDestroyed ? { from: 0, to: 0, empty: true } : editor.state.selection;
      const at = document.activeElement;
      // The words stay chosen in the editor while the link field or a swatch has the focus.
      const held = Boolean(dom && (dom.contains(at) || at?.closest?.('[' + SHARED_BAR_ATTR + '], .v3-bk-link')));
      if (down || !dom || empty || !held) return setRect(null);
      try {
        const a = editor.view.domAtPos(from);
        const b = editor.view.domAtPos(to);
        const range = document.createRange();
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset);
        setRect(range.getBoundingClientRect());
      } catch {
        setRect(null);
      }
    };
    const onDown = (event: Event) => {
      if ((event.target as Element)?.closest?.('.ProseMirror')) down = true;
    };
    const onUp = () => {
      down = false;
      window.setTimeout(read, 0);
    };
    read();
    editor.on('selectionUpdate', read);
    editor.on('transaction', read);
    document.addEventListener('focusin', read);
    document.addEventListener('selectionchange', read);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('mouseup', onUp, true);
    document.addEventListener('scroll', read, true);
    window.addEventListener('resize', read);
    return () => {
      if (!editor.isDestroyed) {
        editor.off('selectionUpdate', read);
        editor.off('transaction', read);
      }
      document.removeEventListener('focusin', read);
      document.removeEventListener('selectionchange', read);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('mouseup', onUp, true);
      document.removeEventListener('scroll', read, true);
      window.removeEventListener('resize', read);
    };
  }, [editor, on]);
  return rect;
}

/** The small formatting bar beside the selected words (mouse and hardware keyboard). */
function WordBar({ editor, words, wrap, host, link }: { editor: Editor; words: DOMRect; wrap: HTMLElement; host: HTMLElement; link: { open: boolean; toggle: () => void } }) {
  const tools = useWordTools(editor, link);
  const [more, setMore] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; under: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const frame = wrap.getBoundingClientRect();
    // R3: before the table is scrolled the headings stand lower than where they stick. The bar keeps clear of them there too.
    const heads = wrap.querySelector('.v3-bk-grid thead')?.getBoundingClientRect().bottom ?? 0;
    const ceiling = Math.max(stickyBottom(wrap), heads, frame.top) + 4;
    const floor = frame.bottom - 4;
    // The words scrolled out of the table's room: the bar goes with them.
    if (words.bottom < ceiling || words.top > floor) return setPlace(null);
    const gap = 8;
    let top = words.top - el.offsetHeight - gap;
    let under = false;
    if (top < ceiling) {
      top = words.bottom + gap;
      under = true;
    }
    const left = Math.max(frame.left + 8, Math.min(words.left + words.width / 2 - el.offsetWidth / 2, frame.right - el.offsetWidth - 8));
    setPlace((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left, under }));
  }, [words, wrap, more]);
  // Keys: Alt+F10 goes from the words into the bar, the arrows move along it, Escape goes back to the words.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && event.key === 'F10') {
        event.preventDefault();
        bar.current?.querySelector<HTMLButtonElement>('button')?.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);
  const onBarKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      editor.commands.focus(undefined, { scrollIntoView: false });
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || (event.target as Element).closest('.tc-pop')) return;
    const all = [...(bar.current?.querySelectorAll<HTMLButtonElement>('.p671-wb-row > button') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    event.preventDefault();
    event.stopPropagation();
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : (at + all.length + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1)) % all.length;
    all[to]?.focus();
  };
  return createPortal(
    <div ref={bar} className="p671-wb" role="toolbar" aria-label="Format the selected words" aria-keyshortcuts="Alt+F10" onKeyDown={onBarKey} data-under={place?.under || undefined} style={place ? { top: place.top, left: place.left } : { visibility: 'hidden' }} onMouseDown={keep} {...{ [SHARED_BAR_ATTR]: '' }}>
      <div className="p671-wb-row">
        {tools.first}
        <i className="p671-wb-sep" aria-hidden="true" />
        <ToolButton label={more ? 'Fewer tools' : 'More tools'} popup pressed={more} onPress={() => setMore((m) => !m)}>
          <EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />
        </ToolButton>
      </div>
      {more ? <div className="p671-wb-row p671-wb-more">{tools.rest}</div> : null}
      {tools.pick}
    </div>,
    host,
  );
}

/** The same tools in the cell bar above the on-screen keyboard, while words are selected. Done stays. */
function KbTools({ editor, bar, link }: { editor: Editor; bar: HTMLElement; link: { open: boolean; toggle: () => void } }) {
  const tools = useWordTools(editor, link);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    bar.setAttribute('data-p671-fmt', '');
    return () => bar.removeAttribute('data-p671-fmt');
  }, [bar]);
  const onScroll = () => {
    const el = strip.current;
    el?.toggleAttribute('data-end', el.scrollWidth - el.scrollLeft - el.clientWidth < 2);
  };
  useLayoutEffect(onScroll);
  // R3: swatches open upwards from here. The table moves on until the last line of the selected words is 8px clear of them,
  // never so far that the line passes under the headings. At the table's end it stays, and the swatches may lie on the words.
  const open = Boolean(tools.pick);
  useEffect(() => {
    if (!open) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const pop = document.querySelector('.tc-pop');
        const wrap = (editor.view.dom as HTMLElement).closest<HTMLElement>('.v3-bk-wrap');
        if (!pop || !wrap || editor.isDestroyed) return;
        const { from, to } = editor.state.selection;
        const line = editor.view.coordsAtPos(to, -1);
        const head = Math.max(stickyBottom(wrap), wrap.getBoundingClientRect().top);
        const by = Math.min(line.bottom - (pop.getBoundingClientRect().top - 8), editor.view.coordsAtPos(from, 1).top - (head + 8), line.top - (head + 8));
        if (by > 0) wrap.scrollTop += by;
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [open, editor]);
  return createPortal(
    <div className="p671-kt" role="toolbar" aria-label="Format the selected words" ref={strip} onScroll={onScroll} {...{ [SHARED_BAR_ATTR]: '' }}>
      {tools.first}
      <i className="p671-wb-sep" aria-hidden="true" />
      {tools.rest}
      <i className="p671-kt-fade" aria-hidden="true" />
      {tools.pick}
    </div>,
    bar,
  );
}

/** A made-up on-screen keyboard, so a picture can show a phone with the keyboard up. Not part of the design. */
function MockKeyboard({ height, host }: { height: number; host: HTMLElement }) {
  const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  return createPortal(
    <div className="p671-kb" style={{ height }} aria-hidden="true">
      {rows.map((row, i) => (
        <div key={row} className="p671-kb-row" data-row={i}>
          {i === 2 ? <span className="p671-kb-fn">⇧</span> : null}
          {row.split('').map((key) => (
            <span key={key}>{key}</span>
          ))}
          {i === 2 ? <span className="p671-kb-fn">⌫</span> : null}
        </div>
      ))}
      <div className="p671-kb-row" data-row={3}>
        <span className="p671-kb-fn">123</span>
        <span className="p671-kb-space">space</span>
        <span className="p671-kb-fn">return</span>
      </div>
    </div>,
    host,
  );
}

function Floating({ anchor, wrap, host, className, label, children, onClose }: { anchor: () => HTMLElement | null; wrap: HTMLElement | null; host: HTMLElement; className?: string; label: string; children: ReactNode; onClose: (refocus: boolean) => void }) {
  const panel = useRef<HTMLElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight?: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const locate = useCallback(() => {
    const el = panel.current;
    const cell = anchor();
    if (!el || !cell) return;
    const next = placeMenu(cell.getBoundingClientRect(), { width: el.offsetWidth, height: el.scrollHeight + el.offsetHeight - el.clientHeight }, { width: window.innerWidth, height: window.innerHeight - (p671().kb || 0), top: wrap ? stickyBottom(wrap) : 0 });
    setPlace((prev) => (prev && prev.top === next.top && prev.left === next.left ? prev : { top: next.top, left: next.left, maxHeight: next.maxHeight }));
  }, [anchor, wrap]);
  useLayoutEffect(() => locate());
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (panel.current?.contains(target) || target?.closest?.('.tc-pop')) return;
      closeRef.current(false);
    };
    const onScroll = (event: Event) => {
      if (!panel.current?.contains(event.target as Node)) locate();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', locate);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', locate);
    };
  }, [locate]);
  const placed = place !== null;
  useEffect(() => {
    if (placed) panel.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [placed]);
  return createPortal(
    <section
      ref={panel}
      className={'v3-bk-menu ' + (className ?? '')}
      role="group"
      aria-label={label}
      style={place ? { top: place.top, left: place.left, maxHeight: place.maxHeight } : { visibility: 'hidden' }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
          return;
        }
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        const all = [...(panel.current?.querySelectorAll<HTMLButtonElement>('.v3-bk-mstrip > button, .v3-bk-mi') ?? [])];
        const at = all.indexOf(document.activeElement as HTMLButtonElement);
        event.preventDefault();
        all[(at + all.length + (event.key === 'ArrowDown' ? 1 : -1)) % all.length]?.focus();
      }}
      {...{ [SHARED_BAR_ATTR]: '' }}
    >
      {children}
    </section>,
    host,
  );
}

export function Proto671({ api }: { api: any }) {
  const apiRef = useRef(api);
  apiRef.current = api;
  const { rows, table, readOnly, selAt, editing, editor } = api;
  const [rng, setRngState] = useState<Rng | null>(null);
  const rngRef = useRef<Rng | null>(null);
  const setRng = (next: Rng | null) => {
    rngRef.current = next;
    setRngState(next);
  };
  const [copied, setCopied] = useState<{ ids: number[]; c0: number; c1: number } | null>(null);
  const [menu, setMenu] = useState<At | null>(null);
  const [note, setNote] = useState<{ text: string; n: number } | null>(null);
  const svcKey = String(api.serviceName ?? '');
  const [checks, setChecksState] = useState<Check[]>(() => held.checks.get(svcKey) ?? []);
  const setChecks = (next: Check[] | ((prev: Check[]) => Check[])) =>
    setChecksState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      held.checks.set(svcKey, value);
      return value;
    });
  const [checkOpen, setCheckOpen] = useState<number | null>(null);
  const [fmtOn, setFmtOn] = useState(false);
  const [many, setMany] = useState<Editor[] | null>(null);
  const [, redraw] = useState(0);
  const clip = { get current() { return held.block; }, set current(block: Block | null) { held.block = block; } };
  const pending = useRef(new Map<string, [number, string, string]>());
  const queued = useRef<string | null>(null);
  const host = (api.frameRef.current?.closest('.v3') as HTMLElement | null) ?? null;
  const touch = coarse();

  const rowOf = (id: number) => rows.findIndex((row: any) => row.id === id);
  const rectOf = (r: Rng | null): Rect | null => {
    if (!r) return null;
    const ra = rowOf(r.a.id);
    const rf = rowOf(r.f.id);
    if (ra < 0 || rf < 0) return null;
    return { r0: Math.min(ra, rf), r1: Math.max(ra, rf), c0: Math.min(r.a.col, r.f.col), c1: Math.max(r.a.col, r.f.col) };
  };
  const rect = rectOf(rng);
  const multi = Boolean(rect && (rect.r0 !== rect.r1 || rect.c0 !== rect.c1));
  /** The block an action is about: the range, else the one selected cell. */
  const target = (): Rect | null => {
    const A = apiRef.current;
    return rectOf(rngRef.current) ?? (A.selAt ? { r0: A.selAt.row, r1: A.selAt.row, c0: A.selAt.col, c1: A.selAt.col } : null);
  };
  const refOf = (at: At): Ref => ({ id: apiRef.current.rows[at.row].id, col: at.col });

  // The range belongs to the selected cell: selecting another cell, or opening one, ends it.
  const selKey = selAt ? ck(selAt.row, selAt.col) : '';
  useEffect(() => {
    const r = rngRef.current;
    if (!r) return;
    if (editing || !selAt || rows[selAt.row]?.id !== r.a.id || selAt.col !== r.a.col) setRng(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey, editing]);
  useEffect(() => {
    if (!multi) {
      setFmtOn(false);
      setMany(null);
    }
  }, [multi]);

  // ---- what is selected and what was copied, drawn on the cells themselves, so the pinned column needs nothing extra ----
  const painted = useRef<HTMLElement[]>([]);
  useLayoutEffect(() => {
    for (const el of painted.current) {
      el.removeAttribute('data-rg');
      el.removeAttribute('data-cp');
    }
    painted.current = [];
    const mark = (r: Rect, attr: string) => {
      for (let row = r.r0; row <= r.r1; row++) {
        for (let col = r.c0; col <= r.c1; col++) {
          const el = api.cells.get(ck(row, col));
          if (!el) continue;
          const edges = [row === r.r0 && 't', col === r.c1 && 'r', row === r.r1 && 'b', col === r.c0 && 'l'].filter(Boolean).join(' ');
          el.setAttribute(attr, edges || 'in');
          painted.current.push(el);
        }
      }
    };
    if (rect && multi) mark(rect, 'data-rg');
    if (copied) {
      const at = copied.ids.map(rowOf).filter((row) => row >= 0);
      if (at.length) mark({ r0: Math.min(...at), r1: Math.max(...at), c0: copied.c0, c1: copied.c1 }, 'data-cp');
    }
    api.frameRef.current?.toggleAttribute('data-p671-multi', multi);
  });

  const say = (text: string) => setNote({ text, n: seq++ });
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 7000);
    return () => window.clearTimeout(timer);
  }, [note]);
  // The Save bar can appear with the same change that the note speaks of: the note is placed again once it is there.
  useEffect(() => {
    if (!note) return;
    const frame = requestAnimationFrame(() => redraw((n) => n + 1));
    const later = window.setTimeout(() => redraw((n) => n + 1), 160);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(later);
    };
  }, [note]);

  // ---- growing the range ----
  const extendTo = (at: At) => {
    const A = apiRef.current;
    if (!A.selAt) return;
    setRng({ a: refOf(A.selAt), f: refOf(at) });
    A.cells.get(ck(at.row, at.col))?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const extendBy = (key: string, edge: boolean) => {
    const A = apiRef.current;
    if (!A.selAt) return;
    const r = rngRef.current;
    const fRow = r ? A.rows.findIndex((row: any) => row.id === r.f.id) : A.selAt.row;
    const f = { row: fRow < 0 ? A.selAt.row : fRow, col: r ? r.f.col : A.selAt.col };
    const last = { row: A.rows.length - 1, col: A.table.length - 1 };
    if (key === 'ArrowDown') f.row = edge ? last.row : Math.min(last.row, f.row + 1);
    if (key === 'ArrowUp') f.row = edge ? 0 : Math.max(0, f.row - 1);
    if (key === 'ArrowRight') f.col = edge ? last.col : Math.min(last.col, f.col + 1);
    if (key === 'ArrowLeft') f.col = edge ? 0 : Math.max(0, f.col - 1);
    extendTo(f);
  };

  // ---- the block as the clipboard holds it ----
  const takeBlock = (r: Rect): Block => {
    const A = apiRef.current;
    const cells = [];
    for (let row = r.r0; row <= r.r1; row++) {
      const line = [];
      for (let col = r.c0; col <= r.c1; col++) line.push(takeCell(A.table[col], A.rows[row], A.valueOf, A.songs));
      cells.push(line);
    }
    return { cols: A.table.slice(r.c0, r.c1 + 1).map((c: any) => ({ key: c.key, label: c.label, kind: c.kind })), service: A.serviceName, cells };
  };
  const noteCopied = (r: Rect, block: Block, cut: boolean) => {
    clip.current = block;
    setCopied(cut ? null : { ids: apiRef.current.rows.slice(r.r0, r.r1 + 1).map((row: any) => row.id), c0: r.c0, c1: r.c1 });
  };

  /** Empties the block. A name is never emptied: the row keeps it. A section's set time stays too. */
  const clearBlock = (r: Rect | null = target()) => {
    const A = apiRef.current;
    if (!r || A.readOnly || !A.draft || A.locked) return;
    const writes: Array<[number, string, string]> = [];
    let names = 0;
    for (let row = r.r0; row <= r.r1; row++) {
      const activity = A.rows[row];
      if (A.isDeleted(activity)) continue;
      for (let col = r.c0; col <= r.c1; col++) {
        const column = A.table[col];
        if (column.kind === 'title') names += 1;
        else if (A.shut({ row, col })) continue;
        else if (column.kind === 'rich') writes.push([activity.id, column.key, '']);
        else if (column.kind === 'people') for (const cell of activity.people) writes.push([activity.id, cell.key, '']);
        else if (column.kind === 'minutes') writes.push([activity.id, column.key, '0']);
      }
    }
    A.draft.setBlock(writes.filter(([id, key, value]) => A.valueOf(A.rows.find((x: any) => x.id === id), key) !== value));
    if (names) say(names === 1 ? 'The activity name stays.' : 'Activity names stay.');
  };

  /** A block pasted from its first cell on. What is not clear is asked; what does not fit is said. */
  const applyPaste = (block: Block | null) => {
    const A = apiRef.current;
    const r = target();
    if (!r || A.readOnly || !A.draft || A.locked) return;
    if (!block) return say('Nothing to paste.');
    const start = { row: r.r0, col: r.c0 };
    const width = block.cells[0]?.length ?? 0;
    // Copied here and pasted from the column it came from: each column lands in its own column.
    const byName = Boolean(block.cols && block.cols[0]?.key === A.table[start.col].key);
    const colMap = Array.from({ length: width }, (_, c) => (byName ? A.table.findIndex((t: any) => t.key === block.cols![c].key) : start.col + c < A.table.length ? start.col + c : -1));
    const leftCols = block.cols && byName ? block.cols.filter((_, c) => colMap[c] < 0).map((c) => c.label) : [];
    const noRoom = byName ? 0 : colMap.filter((c) => c < 0).length;
    const writes: Array<[number, string, string]> = [];
    const asked: Check[] = [];
    let leftRows = 0;
    let badTimes = 0;
    let kept = 0;
    let end = { ...start };
    block.cells.forEach((line, i) => {
      const row = start.row + i;
      const activity = A.rows[row];
      if (!activity) return void (leftRows += 1);
      if (A.isDeleted(activity)) return void (kept += 1);
      line.forEach((cell, c) => {
        const col = colMap[c];
        if (col < 0) return;
        const column = A.table[col];
        end = { row: Math.max(end.row, row), col: Math.max(end.col, col) };
        if (column.kind !== 'title' && A.shut({ row, col })) return void (kept += 1);
        if (column.kind === 'title') {
          const [name, songLine] = cell.text.split('\n');
          const title = (name ?? '').replace(/\s+/g, ' ').trim();
          if (title) writes.push([activity.id, TITLE_FIELD_KEY, titleToStored(title)]);
          if (activity.section) return;
          if (cell.song) {
            A.draft.onSongPicked(cell.song);
            writes.push([activity.id, SONG_FIELD_KEY, String(cell.song.id)]);
          } else if (songLine?.trim()) {
            const found = matchSong(songLine);
            if (found.song) {
              A.draft.onSongPicked(found.song);
              writes.push([activity.id, SONG_FIELD_KEY, String(found.song.id)]);
            } else asked.push({ cid: seq++, id: activity.id, col, key: SONG_FIELD_KEY, kind: 'song', typed: songLine.trim(), candidates: found.candidates.map((s) => ({ label: s.title + (s.key ? ' · Key ' + s.key : ''), value: s })) });
          }
        } else if (column.kind === 'minutes') {
          const minutes = parseDuration(cell.text);
          if (minutes === null) badTimes += cell.text.trim() ? 1 : 0;
          else writes.push([activity.id, DURATION_FIELD_KEY, durationToStored(minutes)]);
        } else if (column.kind === 'people') {
          if (activity.people.length === 0) return void (kept += 1);
          if (cell.people) {
            const keys = new Set(activity.people.map((p: any) => p.key));
            const spare = cell.people.filter((entry) => !keys.has(entry.key));
            for (const p of activity.people) writes.push([activity.id, p.key, (cell.people.find((entry) => entry.key === p.key) ?? spare.shift())?.value ?? '']);
          } else {
            const key = activity.people[0].key;
            const clear: string[] = [];
            for (const typed of cell.text.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean)) {
              if (/\(guest\)$/i.test(typed)) clear.push(typed);
              else {
                // Without a connection Rock cannot be asked: every name from elsewhere waits.
                // Someone this runsheet already holds as a person is known without asking.
                const here = A.rows.flatMap((x: any) => x.people.flatMap((p: any) => String(A.valueOf(x, p.key)).split(/[,;\n]+/).map((n: string) => n.trim()))).find((n: string) => n && !/\(guest\)$/i.test(n) && n.toLowerCase() === typed.toLowerCase());
                const found = A.offline ? { person: here as string | undefined, candidates: [] as string[] } : matchPerson(typed);
                if (found.person) clear.push(found.person);
                else asked.push({ cid: seq++, id: activity.id, col, key, kind: 'person', typed, candidates: found.candidates.map((name) => ({ label: name, value: name })) });
              }
            }
            activity.people.forEach((p: any, n: number) => writes.push([activity.id, p.key, n === 0 ? clear.join(', ') : '']));
          }
        } else writes.push([activity.id, column.key, cell.kind === 'rich' && cell.html !== undefined ? cell.html : textToRich(cell.text)]);
      });
    });
    A.draft.setBlock(writes.filter(([id, key, value]) => A.valueOf(A.rows.find((x: any) => x.id === id), key) !== value));
    A.select(start);
    setRng(end.row !== start.row || end.col !== start.col ? { a: refOf(start), f: refOf(end) } : null);
    setCopied(null);
    setChecks((prev) => [...prev.filter((old) => !asked.some((n) => n.id === old.id && n.col === old.col)), ...asked]);
    setCheckOpen(asked[0]?.cid ?? null);
    const said = [
      leftCols.length ? leftCols.join(', ') + (leftCols.length === 1 ? ' is' : ' are') + ' not in this service. ' + (leftCols.length === 1 ? 'It was' : 'They were') + ' left out.' : '',
      noRoom ? noRoom + (noRoom === 1 ? ' column' : ' columns') + ' did not fit to the right.' : '',
      leftRows ? leftRows + (leftRows === 1 ? ' row' : ' rows') + ' did not fit below the last activity.' : '',
      badTimes ? badTimes + (badTimes === 1 ? ' duration was' : ' durations were') + ' not a time. Left as ' + (badTimes === 1 ? 'it was.' : 'they were.') : '',
      kept ? kept + (kept === 1 ? ' cell takes' : ' cells take') + ' no paste. Left as ' + (kept === 1 ? 'it was.' : 'they were.') : '',
    ].filter(Boolean);
    if (said.length) say(said.join(' '));
  };

  const copyNow = (cut: boolean) => {
    const r = target();
    if (!r) return;
    const block = takeBlock(r);
    noteCopied(r, block, cut);
    try {
      const item = new ClipboardItem({ 'text/plain': new Blob([blockTsv(block)], { type: 'text/plain' }), 'text/html': new Blob([blockHtml(block)], { type: 'text/html' }) });
      navigator.clipboard?.write?.([item])?.catch(() => undefined);
    } catch {
      navigator.clipboard?.writeText?.(blockTsv(block))?.catch(() => undefined);
    }
    if (cut) clearBlock(r);
  };
  const pasteNow = async () => {
    let block: Block | null = clip.current;
    try {
      const items = await navigator.clipboard.read();
      let html = '';
      let text = '';
      for (const item of items) {
        if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
        if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
      }
      block = readClip(html, text) ?? block;
    } catch {
      /* The browser did not let the clipboard be read: what was copied here is pasted. */
    }
    applyPaste(block);
  };

  // ---- formatting a block: every selected text cell, as one step ----
  const richCells = useMemo(() => {
    if (!rect || !multi || readOnly) return [];
    const list: Array<{ id: number; key: string; value: string }> = [];
    for (let row = rect.r0; row <= rect.r1; row++) {
      for (let col = rect.c0; col <= rect.c1; col++) {
        const column = table[col];
        if (column.kind === 'rich' && !api.shut({ row, col }) && !api.isDeleted(rows[row])) list.push({ id: rows[row].id, key: column.key, value: api.valueOf(rows[row], column.key) });
      }
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rect?.r0, rect?.r1, rect?.c0, rect?.c1, multi, readOnly, rows, table]);
  const flush = useCallback(() => {
    const writes = [...pending.current.values()];
    pending.current.clear();
    if (writes.length) apiRef.current.draft?.setBlock(writes);
  }, []);
  const proxy = useMemo(() => (many && many.length ? manyEditors(many, flush) : null), [many, flush]);
  useEffect(() => {
    const command = queued.current;
    if (!proxy || !command) return;
    queued.current = null;
    (proxy.chain() as any)[command]().run();
  }, [proxy]);
  const formatBlock = (command: string) => {
    if (proxy) (proxy.chain() as any)[command]().run();
    else {
      queued.current = command;
      setFmtOn(true);
    }
  };

  // ---- the keys, the mouse and the touch of a block ----
  useEffect(() => {
    const tableEl: HTMLElement | null = api.tableRef.current;
    const frame: HTMLElement | null = api.frameRef.current;
    const wrap: HTMLElement | null = api.wrapRef.current;
    if (!tableEl || !frame || !wrap) return;
    let drag: { start: At; on: boolean } | null = null;
    let swallow = false;
    let press = 0;
    const stop = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const inRange = (at: At) => {
      const r = rectOf(rngRef.current);
      return Boolean(r && (r.r0 !== r.r1 || r.c0 !== r.c1) && at.row >= r.r0 && at.row <= r.r1 && at.col >= r.c0 && at.col <= r.c1);
    };
    const onDown = (event: MouseEvent) => {
      const A = apiRef.current;
      const el = (event.target as Element).closest?.('[data-cell]');
      if (event.button !== 0 || !el || el.hasAttribute('data-editing') || (event.target as Element).closest('button, a')) return;
      const at = parseCell(el)!;
      if (event.shiftKey && A.selAt && !A.editing) {
        stop(event);
        extendTo(at);
        swallow = true;
        return;
      }
      drag = { start: at, on: false };
    };
    const onMove = (event: MouseEvent) => {
      if (!drag || !(event.buttons & 1)) return;
      const A = apiRef.current;
      const el = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-cell]');
      if (!el || !tableEl.contains(el)) return;
      const at = parseCell(el)!;
      if (!drag.on) {
        if (at.row === drag.start.row && at.col === drag.start.col) return;
        drag.on = true;
        A.select(drag.start);
        frame.setAttribute('data-p671-drag', '');
        window.getSelection()?.removeAllRanges();
      }
      setRng({ a: refOf(drag.start), f: refOf(at) });
      // Near an edge of the table's room, the table moves on.
      const box = wrap.getBoundingClientRect();
      const top = stickyBottom(wrap);
      if (event.clientY > box.bottom - 36) wrap.scrollTop += 16;
      else if (event.clientY < top + 24) wrap.scrollTop -= 16;
      if (event.clientX > box.right - 36) wrap.scrollLeft += 16;
      else if (event.clientX < box.left + 36) wrap.scrollLeft -= 16;
    };
    const onUp = () => {
      if (drag?.on) {
        swallow = true;
        frame.removeAttribute('data-p671-drag');
        window.setTimeout(() => (swallow = false), 50);
      }
      drag = null;
    };
    const onClick = (event: MouseEvent) => {
      const A = apiRef.current;
      if (swallow) {
        swallow = false;
        stop(event);
        return;
      }
      // Someone who may only read selects a cell too: to copy it.
      const at = parseCell(event.target as Element);
      if (A.readOnly && at && !(event.target as Element).closest('a, button')) {
        setRng(null);
        A.select(at);
      }
    };
    const onMenu = (event: MouseEvent) => {
      const A = apiRef.current;
      const at = parseCell(event.target as Element);
      if (!at || (event.target as Element).closest('a') || (A.editing && A.selAt?.row === at.row && A.selAt?.col === at.col)) return;
      if (!inRange(at) && !A.readOnly) return;
      stop(event);
      if (!inRange(at)) {
        setRng(null);
        A.select(at);
      }
      setMenu(at);
    };
    const onKey = (event: KeyboardEvent) => {
      const A = apiRef.current;
      const el = event.target as HTMLElement;
      if (!el.hasAttribute?.('data-cell')) return;
      const at = parseCell(el)!;
      const mod = event.metaKey || event.ctrlKey;
      const letter = event.key.toLowerCase();
      const isMulti = inRange(A.selAt ?? at);
      if (event.shiftKey && event.key.startsWith('Arrow') && !event.altKey) {
        stop(event);
        extendBy(event.key, mod);
      } else if (mod && letter === 'a' && !event.shiftKey) {
        stop(event);
        A.select({ row: 0, col: 0 });
        setRng({ a: refOf({ row: 0, col: 0 }), f: refOf({ row: A.rows.length - 1, col: A.table.length - 1 }) });
      } else if (event.key === 'Escape' && rngRef.current) {
        stop(event);
        setRng(null);
        setCopied(null);
      } else if (mod && !event.shiftKey && !event.altKey && (letter === 'c' || letter === 'x' || letter === 'v')) {
        // The browser's own copy, cut or paste follows, and carries the block.
        event.stopPropagation();
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && isMulti && !mod) {
        stop(event);
        clearBlock();
      } else if (mod && !event.shiftKey && !event.altKey && (letter === 'b' || letter === 'i' || letter === 'u') && isMulti && !A.readOnly) {
        stop(event);
        formatBlock(letter === 'b' ? 'toggleBold' : letter === 'i' ? 'toggleItalic' : 'toggleUnderline');
      } else if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && (isMulti || A.readOnly)) {
        stop(event);
        setMenu(A.selAt ?? at);
      } else if (A.readOnly && event.key.startsWith('Arrow')) {
        stop(event);
        const to = { row: Math.max(0, Math.min(A.rows.length - 1, at.row + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0))), col: Math.max(0, Math.min(A.table.length - 1, at.col + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0))) };
        setRng(null);
        A.select(to);
      }
    };
    // A held finger on a block opens the block's menu; for someone who may only read, on any cell.
    const onTouch = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
      const A = apiRef.current;
      const at = parseCell(event.target as Element);
      if (!at || (!inRange(at) && !A.readOnly)) return;
      if (inRange(at)) event.stopPropagation();
      const from = { x: event.clientX, y: event.clientY };
      const cancel = () => {
        window.clearTimeout(press);
        document.removeEventListener('pointermove', moved, true);
        document.removeEventListener('pointerup', cancel, true);
        document.removeEventListener('pointercancel', cancel, true);
      };
      const moved = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) cancel();
      };
      press = window.setTimeout(() => {
        cancel();
        swallow = true;
        if (!inRange(at)) {
          setRng(null);
          A.select(at);
        }
        setMenu(at);
      }, 450);
      document.addEventListener('pointermove', moved, true);
      document.addEventListener('pointerup', cancel, true);
      document.addEventListener('pointercancel', cancel, true);
    };
    const onGrid = () => {
      const el = document.activeElement as HTMLElement | null;
      return Boolean(el?.hasAttribute?.('data-cell') && tableEl.contains(el));
    };
    const onCopy = (event: ClipboardEvent) => {
      const r = target();
      if (!onGrid() || !r || !event.clipboardData) return;
      const A = apiRef.current;
      const cut = event.type === 'cut' && !A.readOnly;
      const block = takeBlock(r);
      event.preventDefault();
      event.clipboardData.setData('text/plain', blockTsv(block));
      event.clipboardData.setData('text/html', blockHtml(block));
      noteCopied(r, block, cut);
      if (cut) clearBlock(r);
    };
    const onPaste = (event: ClipboardEvent) => {
      if (!onGrid() || apiRef.current.readOnly || !event.clipboardData) return;
      event.preventDefault();
      applyPaste(readClip(event.clipboardData.getData('text/html'), event.clipboardData.getData('text/plain')) ?? clip.current);
    };
    tableEl.addEventListener('mousedown', onDown, true);
    tableEl.addEventListener('click', onClick, true);
    tableEl.addEventListener('contextmenu', onMenu, true);
    tableEl.addEventListener('keydown', onKey, true);
    tableEl.addEventListener('pointerdown', onTouch, true);
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('mouseup', onUp, true);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('cut', onCopy, true);
    document.addEventListener('paste', onPaste, true);
    return () => {
      window.clearTimeout(press);
      tableEl.removeEventListener('mousedown', onDown, true);
      tableEl.removeEventListener('click', onClick, true);
      tableEl.removeEventListener('contextmenu', onMenu, true);
      tableEl.removeEventListener('keydown', onKey, true);
      tableEl.removeEventListener('pointerdown', onTouch, true);
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('mouseup', onUp, true);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('cut', onCopy, true);
      document.removeEventListener('paste', onPaste, true);
    };
    // The handlers read what is current through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- names and songs to check: nothing is saved while one is open ----
  const checksRef = useRef(checks);
  checksRef.current = checks;
  useEffect(() => {
    // A check whose row is gone (Undo took the paste back) goes with it.
    setChecks((prev) => {
      const next = prev.filter((c) => {
        const row = rowOf(c.id);
        if (row < 0) return false;
        // Undo took the paste back: the cell is no longer changed.
        return api.draft?.cellMarks?.size ? true : false;
      });
      return next.length === prev.length ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, api.draft?.cellMarks]);
  useEffect(() => {
    const onSave = (event: MouseEvent) => {
      const button = (event.target as Element).closest?.('.v3-dbar button');
      if (!button || button.textContent?.trim() !== 'Save' || checksRef.current.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      setCheckOpen(checksRef.current[0].cid);
    };
    document.addEventListener('click', onSave, true);
    return () => document.removeEventListener('click', onSave, true);
  }, []);
  const settle = (check: Check, choice: any | 'guest' | 'leave') => {
    const A = apiRef.current;
    const activity = A.rows.find((row: any) => row.id === check.id);
    if (activity && choice !== 'leave') {
      if (check.kind === 'song') {
        A.draft.onSongPicked(choice);
        A.draft.setBlock([[check.id, SONG_FIELD_KEY, String(choice.id)]]);
      } else {
        const next = withPerson(A.valueOf(activity, check.key), choice === 'guest' ? check.typed + ' (guest)' : choice);
        if (next !== null) A.draft.setBlock([[check.id, check.key, next]]);
      }
    }
    const rest = checksRef.current.filter((c) => c.cid !== check.cid);
    setChecks(rest);
    setCheckOpen(rest[0]?.cid ?? null);
  };
  const openCheck = checks.find((c) => c.cid === checkOpen) ?? null;
  useEffect(() => {
    if (!openCheck) return;
    const row = rowOf(openCheck.id);
    api.cells.get(ck(row, openCheck.col))?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCheck?.cid]);

  // ---- words selected in the open cell ----
  const strip = Boolean(api.keyboard);
  const words = useSelectedWords(editor ?? null, Boolean(editing && editor) && !readOnly);
  const link = { open: Boolean(api.linkOpen), toggle: api.toggleLink };
  const barEl: HTMLElement | null = strip ? (api.barRef.current?.querySelector('.v3-cb') ?? null) : null;
  // The cell bar mounts after this layer on the render the keyboard comes up: look again.
  useEffect(() => {
    if (strip && words && !barEl) redraw((n) => n + 1);
  });

  // ---- touch: two handles grow the block ----
  const [, tick] = useState(0);
  useEffect(() => {
    if (!touch) return;
    const wrap: HTMLElement | null = api.wrapRef.current;
    const on = () => tick((n) => n + 1);
    wrap?.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      wrap?.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touch]);
  const handleRect = touch && !editing && selAt ? (rect ?? { r0: selAt.row, r1: selAt.row, c0: selAt.col, c1: selAt.col }) : null;
  const handles = (() => {
    const wrap: HTMLElement | null = api.wrapRef.current;
    if (!handleRect || !wrap || menu) return null;
    const tl = api.cells.get(ck(handleRect.r0, handleRect.c0))?.getBoundingClientRect();
    const br = api.cells.get(ck(handleRect.r1, handleRect.c1))?.getBoundingClientRect();
    if (!tl || !br) return null;
    const frame = wrap.getBoundingClientRect();
    const top = stickyBottom(wrap);
    const shown = (x: number, y: number) => y >= top - 2 && y <= frame.bottom + 2 && x >= frame.left - 2 && x <= frame.right + 2;
    const dragHandle = (corner: 'tl' | 'br') => (event: React.PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const A = apiRef.current;
      const r = handleRect;
      // The corner that is not held stays where it is.
      const fixed = corner === 'br' ? { row: r.r0, col: r.c0 } : { row: r.r1, col: r.c1 };
      A.select(fixed);
      const move = (e: PointerEvent) => {
        const at = parseCell(document.elementFromPoint(e.clientX, e.clientY));
        if (at) setRng({ a: refOf(fixed), f: refOf(at) });
        const box = wrap.getBoundingClientRect();
        if (e.clientY > box.bottom - 40) wrap.scrollTop += 14;
        else if (e.clientY < stickyBottom(wrap) + 28) wrap.scrollTop -= 14;
        if (e.clientX > box.right - 28) wrap.scrollLeft += 14;
      };
      const up = () => {
        document.removeEventListener('pointermove', move, true);
        document.removeEventListener('pointerup', up, true);
      };
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', up, true);
    };
    return (
      <>
        {shown(tl.left, tl.top) ? <button type="button" className="p671-h" aria-label="Drag to change where the selection starts" style={{ left: tl.left, top: tl.top }} onPointerDown={dragHandle('tl')} /> : null}
        {shown(br.right, br.bottom) ? <button type="button" className="p671-h" aria-label="Drag to change where the selection ends" style={{ left: br.right, top: br.bottom }} onPointerDown={dragHandle('br')} /> : null}
      </>
    );
  })();

  // For the capture scripts.
  useEffect(() => {
    (window as any).__p671 = {
      range: (a: string, f: string) => {
        const [ar, ac] = a.split(':').map(Number);
        const [fr, fc] = f.split(':').map(Number);
        apiRef.current.select({ row: ar, col: ac });
        setRng({ a: refOf({ row: ar, col: ac }), f: refOf({ row: fr, col: fc }) });
      },
      copy: () => copyNow(false),
      cut: () => copyNow(true),
      clear: () => clearBlock(),
      paste: (text: string, html = '') => applyPaste(readClip(html, text)),
      pasteNow: () => void pasteNow(),
      pasteOwn: () => applyPaste(clip.current),
      menu: (cell: string) => {
        const [row, col] = cell.split(':').map(Number);
        setMenu({ row, col });
      },
      format: (command: string) => formatBlock(command),
      clip: () => (clip.current ? { tsv: blockTsv(clip.current), html: blockHtml(clip.current) } : null),
    };
  });

  const spoken = rect && multi ? (rect.r1 - rect.r0 + 1) + ' rows by ' + (rect.c1 - rect.c0 + 1) + ' columns selected, ' + (rows[rect.r0]?.titleText || 'Untitled') + ' ' + table[rect.c0].label + ' to ' + (rows[rect.r1]?.titleText || 'Untitled') + ' ' + table[rect.c1].label : '';
  if (!host) return null;
  const menuCell = () => (menu ? (api.cells.get(ck(menu.row, menu.col)) ?? null) : null);
  const count = rect ? (rect.r1 - rect.r0 + 1) * (rect.c1 - rect.c0 + 1) : 1;
  const noteAt = (() => {
    const r = rect ?? (selAt ? { r0: selAt.row, r1: selAt.row, c0: selAt.col, c1: selAt.col } : null);
    const wrap: HTMLElement | null = api.wrapRef.current;
    const el = r ? api.cells.get(ck(r.r1, r.c0)) : null;
    if (!note || !el || !wrap) return null;
    const box = el.getBoundingClientRect();
    const frame = wrap.getBoundingClientRect();
    // Whatever lies over the bottom of the table's room: the save bar, the pinned foot, the cell bar, the tab bar.
    const over = [...document.querySelectorAll<HTMLElement>('.v3-dbar, .v3-bk-foot, .v3-cb-layer, .v3-tabbar')].map((el) => el.getBoundingClientRect()).filter((b) => b.height > 0 && b.top > window.innerHeight / 2 && b.top < frame.bottom);
    const floor = Math.min(frame.bottom, ...over.map((b) => b.top), window.innerHeight - (p671().kb || 0)) - 48;
    return { left: Math.max(frame.left + 8, Math.min(box.left, frame.right - 328)), top: Math.max(stickyBottom(wrap) + 4, Math.min(box.bottom + 6, floor)) };
  })();
  const dbar = api.frameRef.current?.querySelector('.v3-dbar-msg') as HTMLElement | null;

  return (
    <>
      {fmtOn && richCells.length > 0 && !menu
        ? createPortal(<FormatHost cells={richCells} onReady={setMany} onChange={(id, key, value) => pending.current.set(id + ':' + key, [id, key, value])} />, host)
        : null}
      {menu && wrapOk(api) ? (
        <Floating anchor={menuCell} wrap={api.wrapRef.current} host={host} label={readOnly ? 'Selected cells' : count + ' selected cells'} onClose={(refocus) => {
          setMenu(null);
          setFmtOn(false);
          if (refocus && apiRef.current.selAt) apiRef.current.cells.get(ck(apiRef.current.selAt.row, apiRef.current.selAt.col))?.focus();
        }}>
          {readOnly ? (
            <button type="button" className="v3-bk-mi p671-mi-ic" onClick={() => (copyNow(false), setMenu(null))}>
              <DocumentDuplicateIcon aria-hidden="true" />
              Copy
            </button>
          ) : (
            <>
              <div className="v3-bk-mstrip" role="toolbar" aria-label={count + ' selected cells'}>
                <button type="button" aria-label="Cut" title="Cut" onClick={() => (copyNow(true), setMenu(null))}>
                  <ScissorsIcon aria-hidden="true" />
                </button>
                <button type="button" aria-label="Copy" title="Copy" onClick={() => (copyNow(false), setMenu(null))}>
                  <DocumentDuplicateIcon aria-hidden="true" />
                </button>
                <button type="button" aria-label="Paste" title="Paste" onClick={() => (setMenu(null), void pasteNow())}>
                  <ClipboardIcon aria-hidden="true" />
                </button>
                {richCells.length > 0 ? <BulkFormatBar editor={proxy} column={richCells.length + ' text cells'} activity="the selection" /> : null}
                <i className="v3-bk-mfade" aria-hidden="true" />
              </div>
              {richCells.length > 0 ? <FormatHost cells={richCells} onReady={setMany} onChange={(id, key, value) => pending.current.set(id + ':' + key, [id, key, value])} /> : null}
              <button type="button" className="v3-bk-mi" onClick={() => (clearBlock(), setMenu(null))}>
                Clear
              </button>
            </>
          )}
        </Floating>
      ) : null}
      {openCheck ? (
        <Floating
          anchor={() => api.cells.get(ck(rowOf(openCheck.id), openCheck.col)) ?? null}
          wrap={api.wrapRef.current}
          host={host}
          className="p671-ask"
          label={'Choose for ' + openCheck.typed}
          onClose={() => setCheckOpen(null)}
        >
          <p className="p671-ask-q">
            {openCheck.kind === 'song' ? 'Which song is ' : 'Who is '}
            <b>{openCheck.typed}</b>?
          </p>
          {api.offline ? <p className="p671-ask-q">People search needs a connection.</p> : openCheck.candidates.length === 0 ? <p className="p671-ask-q">{openCheck.kind === 'song' ? 'No song of that name.' : 'No one of that name in Rock.'}</p> : null}
          {openCheck.candidates.map((c) => (
            <button key={c.label} type="button" className="v3-bk-mi" onClick={() => settle(openCheck, c.value)}>
              {c.label}
            </button>
          ))}
          <div className="p671-ask-rule" />
          {openCheck.kind === 'person' ? (
            <button type="button" className="v3-bk-mi" onClick={() => settle(openCheck, 'guest')}>
              Add as guest
            </button>
          ) : null}
          <button type="button" className="v3-bk-mi" onClick={() => settle(openCheck, 'leave')}>
            Leave out
          </button>
        </Floating>
      ) : null}
      {checks.map((check) => {
        const cell = api.cells.get(ck(rowOf(check.id), check.col));
        return cell
          ? createPortal(
              <button
                type="button"
                className="p671-chk"
                aria-label={'Choose ' + (check.kind === 'song' ? 'the song' : 'who') + ' for ' + check.typed}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setCheckOpen(check.cid);
                }}
              >
                {check.typed}
                <b aria-hidden="true">?</b>
              </button>,
              cell,
              'chk' + check.cid,
            )
          : null;
      })}
      {createPortal(
        <div className="v3-vh" role="status" aria-live="polite">
          {spoken}
        </div>,
        host,
      )}
      {checks.length > 0 && dbar ? createPortal(<span className="p671-tochk"> · {checks.length} to check</span>, dbar) : null}
      {note && noteAt ? createPortal(<div key={note.n} className="p671-note" role="status" style={{ left: noteAt.left, top: noteAt.top }}>{note.text}</div>, host) : null}
      {editing && editor && words && !strip && api.wrapRef.current ? <WordBar editor={editor} words={words} wrap={api.wrapRef.current} host={host} link={link} /> : null}
      {editing && editor && words && strip && barEl ? <KbTools editor={editor} bar={barEl} link={link} /> : null}
      {handles ? createPortal(handles, host) : null}
      {p671().kb > 0 && api.keyboard ? <MockKeyboard height={p671().kb} host={host} /> : null}
    </>
  );
}

const wrapOk = (api: any) => Boolean(api.wrapRef.current);
