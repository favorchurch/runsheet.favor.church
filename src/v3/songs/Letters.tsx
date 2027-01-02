'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { LETTERS, type LetterPlaces } from '@/lib/v3/songs/letters';
import { PAGE_SIZE } from '@/lib/v3/songs/query';
import { cx } from '@/v3/ui';
import { useMedia } from './frame';

/** Under 900 the letters stand in a tall bar at the right edge, which a thumb drags along. On a low screen they are a row, as from 900. */
const TALL = '(max-width: 899px) and (min-height: 560px)';
/** The click that a lifted finger still gives comes well within this. */
const CLICK_MS = 500;
const ROWS = '[data-letter]';

/** How far down the window the list starts, under the bars that stay: the rows' own scroll margin (library.css). */
const lineOf = (row: Element) => Number.parseFloat(window.getComputedStyle(row).scrollMarginTop) || 0;

export interface LettersProps {
  places: LetterPlaces;
  /** Holds the rows. Each has its letter in `data-letter`. */
  list: RefObject<HTMLElement | null>;
  /** The page on screen. */
  page: number;
  /** What is on screen is what was asked for. */
  held: boolean;
  /** What was asked for is on its way. */
  loading: boolean;
  /** Another value with other rows. */
  rows: unknown;
  online: boolean;
  /** "songs" */
  what: string;
  onPage: (page: number) => void;
}

/**
 * A to Z beside a list (issue 800). A letter puts its first entry at the top, on another page too. The letter of
 * the first row in view is marked. One with no entry does nothing.
 */
export function Letters({ places, list, page, held, loading, rows, online, what, onPage }: LettersProps) {
  const tall = useMedia(TALL, false);
  const [current, setCurrent] = useState<string>();
  /** The letter under the finger that came first, and how far down the bar it is. */
  const [drag, setDrag] = useState<{ finger: number; letter: string; y: number } | null>(null);
  /** The letter that Tab comes to, while the focus is on another than the marked one. */
  const [stop, setStop] = useState<string>();
  const bar = useRef<HTMLOListElement>(null);
  const lifted = useRef(-CLICK_MS);
  /** A letter of a page that is on its way. When that page was not read it waits for "Try again". */
  const coming = useRef<{ letter: string; page: number; places: string; focus: boolean } | null>(null);
  /** The letter gone to last. Near the end of a page its first entry cannot come to the top: it is marked until the next scroll. */
  const chosen = useRef<{ letter: string; y: number } | null>(null);

  const arrived = useRef('');

  const at = new Map(places);
  const signature = JSON.stringify(places);
  const pageOf = (letter: string) => Math.floor((at.get(letter) ?? 0) / PAGE_SIZE) + 1;
  const canGo = (letter: string) => at.has(letter) && (online || pageOf(letter) === page);

  const show = (letter: string, focus: boolean) => {
    const row = Array.from(list.current?.querySelectorAll<HTMLElement>(ROWS) ?? []).find((candidate) => candidate.dataset.letter === letter);
    if (!row) return;
    window.scrollTo(0, Math.max(0, row.getBoundingClientRect().top + window.scrollY - lineOf(row)));
    chosen.current = { letter, y: window.scrollY };
    setCurrent(letter);
    if (focus) (row.matches('button') ? row : row.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  };
  const go = (letter: string, focus: boolean) => {
    if (!canGo(letter)) return;
    coming.current = null;
    if (held && pageOf(letter) === page) {
      show(letter, focus);
      return;
    }
    coming.current = { letter, page: pageOf(letter), places: signature, focus };
    chosen.current = null;
    setCurrent(letter);
    onPage(pageOf(letter));
  };

  const mark = useRef(() => undefined as void);
  mark.current = () => {
    if (coming.current && loading) return;
    if (chosen.current && Math.abs(window.scrollY - chosen.current.y) <= 1) return;
    chosen.current = null;
    const all = Array.from(list.current?.querySelectorAll<HTMLElement>(ROWS) ?? []);
    // Under an open song's page the list has no size.
    if (!all.length || !list.current?.getClientRects().length) return;
    const line = lineOf(all[0]) + 1;
    setCurrent((all.find((row) => row.getBoundingClientRect().bottom > line) ?? all[all.length - 1]).dataset.letter);
  };

  useLayoutEffect(() => {
    if (!held) return;
    const wanted = coming.current;
    coming.current = null;
    chosen.current = null;
    if (wanted && wanted.page === page && wanted.places === signature) {
      show(wanted.letter, wanted.focus);
      arrived.current = wanted.letter;
    } else mark.current();
    // The rows say when: with them come the page and the places.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, held]);

  // The page did not come: the mark is again on what is on screen.
  useEffect(() => {
    if (!loading && !held) mark.current();
  }, [loading, held]);

  // A page that was still held shows in the same step as the address changes, and the list then goes to its top (useListTop).
  useEffect(() => {
    const letter = arrived.current;
    arrived.current = '';
    if (letter && chosen.current && window.scrollY !== chosen.current.y) show(letter, false);
  });

  useEffect(() => {
    let frame = 0;
    const later = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => mark.current());
    };
    later();
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  }, []);

  // Where the row is wider than its place, the marked letter stays in view.
  useEffect(() => {
    const row = bar.current;
    const letter = row?.querySelector<HTMLElement>('[aria-current]');
    if (tall || !row || !letter || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = letter.offsetLeft - (row.clientWidth - letter.offsetWidth) / 2;
  }, [current, tall]);

  const under = (event: PointerEvent) => {
    const box = bar.current!.getBoundingClientRect();
    const y = Math.min(Math.max(event.clientY - box.top, 0), Math.max(box.height - 1, 0));
    return { finger: event.pointerId, letter: LETTERS[Math.min(Math.floor((y / (box.height || 1)) * LETTERS.length), LETTERS.length - 1)], y };
  };
  const dragging = tall
    ? {
        onPointerDown: (event: PointerEvent<HTMLElement>) => {
          if (!event.isPrimary || event.button > 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          setDrag(under(event));
        },
        onPointerMove: (event: PointerEvent) => drag?.finger === event.pointerId && setDrag(under(event)),
        onPointerUp: (event: PointerEvent) => {
          if (drag?.finger !== event.pointerId) return;
          setDrag(null);
          lifted.current = event.timeStamp;
          go(under(event).letter, false);
        },
        onPointerCancel: (event: PointerEvent) => drag?.finger === event.pointerId && setDrag(null),
      }
    : {};

  const open = LETTERS.filter(canGo);
  const tabStop = [stop, current].find((letter) => letter !== undefined && open.includes(letter)) ?? open[0];
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const from = open.indexOf((event.target as HTMLElement).dataset.to ?? '');
    const steps: Record<string, number> = { ArrowDown: from + 1, ArrowRight: from + 1, ArrowUp: from - 1, ArrowLeft: from - 1, Home: 0, End: open.length - 1 };
    const to = steps[event.key];
    if (to === undefined || from < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const letter = open[Math.min(Math.max(to, 0), open.length - 1)];
    Array.from(bar.current?.querySelectorAll<HTMLElement>('button') ?? []).find((button) => button.dataset.to === letter)?.focus();
  };

  return (
    // The keys move between the letters inside, each a button of its own.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <nav className={cx('sg-letters', tall ? 'sg-letters-tall' : 'sg-letters-row')} aria-label="A to Z" onKeyDown={onKeyDown} onBlur={() => setStop(undefined)} {...dragging}>
      <ol ref={bar}>
        {LETTERS.map((letter) => {
          const name = letter === '#' ? 'Numbers and signs' : letter;
          const off = !canGo(letter);
          return (
            <li key={letter}>
              <button
                type="button"
                data-to={letter}
                aria-label={at.has(letter) ? name : `${name}: no ${what}`}
                aria-disabled={off || undefined}
                aria-current={current === letter || undefined}
                tabIndex={letter === tabStop ? 0 : -1}
                onFocus={() => setStop(letter)}
                onClick={(event) => {
                  if (event.timeStamp - lifted.current > CLICK_MS) go(letter, event.detail === 0);
                }}
              >
                <i>{letter}</i>
              </button>
            </li>
          );
        })}
      </ol>
      {drag ? (
        <span aria-hidden="true" className={cx('sg-letters-big', !canGo(drag.letter) && 'sg-letters-none')} style={{ top: drag.y }}>
          {drag.letter}
        </span>
      ) : null}
    </nav>
  );
}

export interface Band<T> {
  /** A letter can come twice: a title changed a moment ago is still at its old place, and "#" is before A and after Z. */
  key: string;
  letter: string | undefined;
  rows: T[];
}

/** The rows in runs of one letter, in the order they are in. */
export function inBands<T>(rows: readonly T[], letterOfRow: (row: T) => string | undefined): Array<Band<T>> {
  const bands: Array<Band<T>> = [];
  for (const row of rows) {
    const letter = letterOfRow(row);
    const last = bands[bands.length - 1];
    if (last && last.letter === letter) last.rows.push(row);
    else bands.push({ key: `${letter ?? ''} ${bands.filter((band) => band.letter === letter).length}`, letter, rows: [row] });
  }
  return bands;
}
