'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { Spinner } from '@/v3/ui';

export interface SearchOption {
  id: string;
  label: string;
  meta?: string;
}

/**
 * A search box with results under a field's Add button (people from Rock, songs from the library).
 * Escape closes and hands focus back to the opener; a stale reply never replaces a newer one.
 */
export function SearchPopover({
  label,
  placeholder,
  minChars = 0,
  search,
  onPick,
  onClose,
  extra,
  opener,
}: {
  label: string;
  placeholder: string;
  minChars?: number;
  search: (query: string) => Promise<SearchOption[]>;
  onPick: (option: SearchOption) => void;
  onClose: () => void;
  /** An extra choice built from the query, such as adding a guest by name. */
  extra?: (query: string) => SearchOption | null;
  /** The button that opened it: its own click toggles, so it does not count as outside. */
  opener?: RefObject<HTMLElement | null>;
}) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'done' | 'failed'; options: SearchOption[] }>({ status: 'idle', options: [] });
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const searchRef = useRef(search);
  searchRef.current = search;
  const listId = useId();

  useEffect(() => inputRef.current?.focus(), []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (opener?.current?.contains(target)) return;
      if (wrapRef.current && !wrapRef.current.contains(target)) onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [onClose, opener]);

  useEffect(() => {
    const trimmed = query.trim();
    const mine = ++seq.current;
    if (trimmed.length < minChars) {
      setState({ status: 'idle', options: [] });
      return;
    }
    setState((prev) => ({ status: 'loading', options: prev.options }));
    const timer = setTimeout(() => {
      searchRef.current(trimmed).then(
        (options) => {
          if (seq.current === mine) setState({ status: 'done', options });
        },
        () => {
          if (seq.current === mine) setState({ status: 'failed', options: [] });
        },
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [query, minChars]);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  const extraOption = extra ? extra(query.trim()) : null;
  const options = extraOption ? [...state.options, extraOption] : state.options;

  return (
    <div ref={wrapRef} className="v3-pop v3-pop-start v3-search" role="dialog" aria-label={label} onKeyDown={onKeyDown}>
      <input
        ref={inputRef}
        type="search"
        className="v3-inp"
        aria-label={label}
        aria-controls={listId}
        placeholder={placeholder}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div role="status" className="v3-search-state">
        {state.status === 'loading' ? (
          <span className="v3-fstate">
            <Spinner />
            Searching
          </span>
        ) : state.status === 'failed' ? (
          <span className="v3-fstate v3-fstate-bad">Search did not work. Check your connection and try again.</span>
        ) : state.status === 'done' && state.options.length === 0 ? (
          <span className="v3-fstate">No matches for “{query.trim()}”.</span>
        ) : state.status === 'idle' && minChars > 0 ? (
          <span className="v3-fstate">Type at least {minChars} letters.</span>
        ) : null}
      </div>
      <ul id={listId} className="v3-search-list">
        {options.map((option) => (
          <li key={option.id}>
            <button type="button" className="v3-opt" onClick={() => onPick(option)}>
              <span>{option.label}</span>
              {option.meta ? <span className="v3-ws-meta">{option.meta}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
