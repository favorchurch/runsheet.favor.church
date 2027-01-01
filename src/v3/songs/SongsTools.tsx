'use client';

import { ChevronDownIcon, MagnifyingGlassIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Button, cx, Menu, type MenuItem } from '@/v3/ui';
import { GAPS, NO_KEY, OFFLINE_NOTE, SORTS, TEMPOS, type SongFacets, type SongsAddress } from './view';

export interface SongsToolsProps {
  address: SongsAddress;
  onChange: (patch: Partial<SongsAddress>) => void;
  facets: SongFacets;
  canEdit: boolean;
  /** The library is being read: the box keeps its place and the words wait. */
  waiting?: boolean;
  /** New song, for a person who can add one. */
  onNew?: () => void;
  newRef?: RefObject<HTMLButtonElement | null>;
  online?: boolean;
}

/** The strip fades at an edge that has more, as the Services filter line does. */
function useStripEdges(chosen: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
    setEdge((was) => (was.left === next.left && was.right === next.right ? was : next));
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = el.querySelector<HTMLElement>('[aria-pressed="true"], .sg-chip-on');
    const room = 32;
    if (on && on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth - room) {
      el.scrollLeft = on.offsetLeft + on.offsetWidth - el.clientWidth + room;
    }
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [chosen, measure]);
  return { ref, edge, measure };
}

const counted = (word: ReactNode, count: number) => (
  <>
    {word} <span className="sg-n">{count}</span>
  </>
);

/** A filter word that opens a short menu. Chosen, it turns dark and says what it holds. */
function Chip({ word, shown, items }: { word: string; shown?: string; items: MenuItem[] }) {
  return (
    <Menu
      label={shown ? `${word}: ${shown}` : word}
      selectable
      viewportAnchored
      triggerClassName={cx('v3-fl-chip sg-chip', shown && 'sg-chip-on')}
      trigger={
        <>
          {shown ?? word}
          <ChevronDownIcon aria-hidden="true" className="sg-chev" />
        </>
      }
      items={items}
    />
  );
}

/** The one tools line: Find, then Key, Tempo, Theme, Sort, and for editors Missing, Archived and New song. */
export function SongsTools({ address, onChange, facets, canEdit, waiting = false, onNew, newRef, online = true }: SongsToolsProps) {
  const input = useRef<HTMLInputElement>(null);
  const { find, key, tempo, theme, sort, missing, archived } = address;
  const strip = useStripEdges([key, tempo, theme, missing, archived, waiting].join('|'));

  const item = <N extends keyof SongsAddress>(name: N, value: SongsAddress[N] & string, label: ReactNode): MenuItem => ({
    id: value || 'any',
    label,
    selected: address[name] === value,
    onSelect: () => onChange({ [name]: value }),
  });

  return (
    <div className="v3-svcs-tools">
      <div className="v3-fl" role="search" aria-label="Find songs" data-typed={find ? '' : undefined}>
        <div className="v3-fl-in">
          <MagnifyingGlassIcon aria-hidden="true" className="v3-ic-s" />
          <input
            ref={input}
            type="search"
            aria-label="Find songs"
            placeholder="Find"
            disabled={waiting}
            value={find}
            onChange={(event) => onChange({ find: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && find) {
                event.preventDefault();
                onChange({ find: '' });
              }
            }}
          />
          {find ? (
            <button
              type="button"
              className="v3-fl-x"
              aria-label="Clear"
              onClick={() => {
                onChange({ find: '' });
                input.current?.focus();
              }}
            >
              <XMarkIcon aria-hidden="true" className="v3-ic-s" />
            </button>
          ) : null}
        </div>
        {waiting ? null : (
          <div
            className="v3-fl-strip"
            ref={strip.ref}
            onScroll={strip.measure}
            data-left={strip.edge.left || undefined}
            data-right={strip.edge.right || undefined}
            role="group"
            aria-label="Show only"
          >
            <Chip
              word="Key"
              shown={key ? (key === NO_KEY ? 'No original key' : 'Original ' + key) : undefined}
              items={[
                item('key', '', 'Any original key'),
                ...facets.keys.map(([name, count]) => item('key', name, counted(name, count))),
                item('key', NO_KEY, counted('Not set', facets.noKey)),
              ]}
            />
            <Chip
              word="Tempo"
              shown={TEMPOS.find(([band]) => band === tempo)?.[1]}
              items={[item('tempo', '', 'Any tempo'), ...TEMPOS.map(([band, , label]) => item('tempo', band, counted(label, facets.tempos[band])))]}
            />
            <Chip
              word="Theme"
              shown={theme || undefined}
              items={[item('theme', '', 'Any theme'), ...facets.themes.map(([name, count]) => item('theme', name, counted(name, count)))]}
            />
            <Chip word="Sort" items={SORTS.map(([value, label]) => ({ id: value, label, selected: sort === value, onSelect: () => onChange({ sort: value }) }))} />
            {canEdit ? (
              <>
                <Chip
                  word="Missing"
                  shown={missing ? 'No ' + missing : undefined}
                  items={[
                    item('missing', '', 'Nothing chosen'),
                    ...GAPS.map((gap) => item('missing', gap, counted(gap[0].toUpperCase() + gap.slice(1), facets.missing[gap]))),
                  ]}
                />
                <button type="button" className="v3-fl-chip v3-fl-chip-last" aria-pressed={archived} onClick={() => onChange({ archived: !archived })}>
                  Archived
                </button>
              </>
            ) : null}
          </div>
        )}
      </div>
      {onNew ? (
        <div className="v3-svcs-acts">
          <Button
            ref={newRef}
            variant="primary"
            className="v3-svcs-new"
            icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
            disabled={waiting || !online}
            disabledReason={online ? undefined : OFFLINE_NOTE}
            onClick={onNew}
          >
            New song
          </Button>
        </div>
      ) : null}
    </div>
  );
}
