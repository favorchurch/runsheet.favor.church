'use client';

import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isOverlayStep, withoutOverlay } from '@/v3/ui/overlayHistory';
import { ARCHIVED_CHIP, type FilterChip } from './filterWords';
import './proto543.css';

export interface FilterValue { chip: string; query: string }

function here(): FilterValue {
  if (typeof window === 'undefined') return { chip: '', query: '' };
  const q = new URLSearchParams(window.location.search);
  return { chip: q.get('show') ?? '', query: q.get('q') ?? '' };
}

/** The address holds the filter: a chip is a step of its own, typing rewrites the same step. */
export function useFilterAddress(): [FilterValue, (next: FilterValue) => void] {
  const [value, setValue] = useState<FilterValue>({ chip: '', query: '' });
  useEffect(() => {
    setValue(here());
    const onPop = () => { if (!isOverlayStep()) setValue(here()); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const change = useCallback((next: FilterValue) => {
    const was = here();
    const q = new URLSearchParams(window.location.search);
    if (next.chip) q.set('show', next.chip); else q.delete('show');
    if (next.query) q.set('q', next.query); else q.delete('q');
    const text = q.toString();
    const url = window.location.pathname + (text ? '?' + text : '');
    if (was.chip !== next.chip) window.history.pushState(withoutOverlay(window.history.state), '', url);
    else window.history.replaceState(window.history.state, '', url);
    setValue(next);
  }, []);
  return [value, change];
}

/** One line, always one line: the filter box, then the words, which scroll sideways when they do not fit. */
export function FilterLine({ value, onChange, chips, archived = false, waiting = false }: {
  value: FilterValue;
  onChange: (next: FilterValue) => void;
  chips: readonly FilterChip[];
  /** Planners: the past services are one more chip, at the end. */
  archived?: boolean;
  /** The list is still loading: the line holds its place. */
  waiting?: boolean;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    const next = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
    setEdge((was) => (was.left === next.left && was.right === next.right ? was : next));
  }, []);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const chosen = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chosen) {
      const room = 32;
      if (chosen.offsetLeft < el.scrollLeft + room) el.scrollLeft = chosen.offsetLeft - room;
      else if (chosen.offsetLeft + chosen.offsetWidth > el.scrollLeft + el.clientWidth - room) el.scrollLeft = chosen.offsetLeft + chosen.offsetWidth - el.clientWidth + room;
    }
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [chips, value.chip, measure]);
  const press = (key: string) => onChange({ ...value, chip: value.chip === key ? '' : key });
  const all = archived ? [...chips, { key: ARCHIVED_CHIP, label: 'Archived', words: [] }] : chips;
  return (
    <div className="p5-fl" role="search" aria-label="Filter services" data-typed={value.query ? '' : undefined}>
      <label className="p5-fl-in">
        <MagnifyingGlassIcon aria-hidden="true" className="v3-ic-s" />
        <input
          type="search"
          aria-label="Filter services"
          placeholder="Filter"
          disabled={waiting}
          value={value.query}
          onChange={(event) => onChange({ ...value, query: event.target.value })}
          onKeyDown={(event) => { if (event.key === 'Escape' && value.query) { event.preventDefault(); onChange({ ...value, query: '' }); } }}
        />
      </label>
      {all.length ? (
        <div className="p5-fl-strip" ref={strip} role="group" aria-label="Show only" onScroll={measure} data-left={edge.left || undefined} data-right={edge.right || undefined}>
          {all.map((chip) => (
            <button key={chip.key} type="button" className={chip.key === ARCHIVED_CHIP ? 'p5-chip p5-chip-last' : 'p5-chip'} aria-pressed={value.chip === chip.key} onClick={() => press(chip.key)}>
              {chip.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
