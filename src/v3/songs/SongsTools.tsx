'use client';

import { AdjustmentsHorizontalIcon, ArrowLeftIcon, ChevronDownIcon, MagnifyingGlassIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { MissingDetail } from '@/lib/v3/songs/types';
import { Button, cx, IconButton, Menu, VisuallyHidden, type MenuItem } from '@/v3/ui';
import { ARTISTS, CLEARED, filtersOn, GAPS, isFiltering, NO_KEY, OFFLINE_NOTE, SORTS, TEMPOS, type SongFacets, type SongsAddress } from './view';

export interface SongsToolsProps {
  address: SongsAddress;
  onChange: (patch: Partial<SongsAddress>) => void;
  /** Without `missing` the Missing menu has no counts. */
  facets: Omit<SongFacets, 'missing'> & { missing?: SongFacets['missing'] };
  canEdit: boolean;
  /** There is no library to search yet: Find and Filters keep their places and wait. */
  waiting?: boolean;
  /** New song, for a person who can add one. */
  onNew?: () => void;
  newRef?: RefObject<HTMLButtonElement | null>;
  online?: boolean;
  /** What Find is called. */
  findLabel?: string;
  /** No Filters beside Find. */
  findOnly?: boolean;
}

const gapWord = (gap: MissingDetail) => (gap === 'artist' ? ARTISTS.one : gap);

const counted = (word: ReactNode, count: number | undefined) =>
  count === undefined ? (
    word
  ) : (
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

/** Find: a field in the row. On a phone it is an icon that opens the field over the row. */
function Find({ find, label, onChange, waiting }: { find: string; label: string; onChange: SongsToolsProps['onChange']; waiting: boolean }) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    flushSync(() => setOpen(false));
    opener.current?.focus();
  };
  return (
    <>
      <span className="sg-find-o">
        <IconButton
          ref={opener}
          label={find ? `Find: ${find}` : 'Find'}
          aria-expanded={open}
          disabled={waiting}
          icon={<MagnifyingGlassIcon aria-hidden="true" className="v3-ic" />}
          onClick={() => {
            // In the same press, or a phone keeps its keyboard shut.
            flushSync(() => setOpen(true));
            input.current?.focus();
          }}
        />
        {find ? <span className="sg-dot" aria-hidden="true" /> : null}
      </span>
      <div className="v3-fl sg-find" role="search" aria-label={label} data-typed={find ? '' : undefined} data-open={open || undefined}>
        <IconButton className="sg-find-x" label="Close Find" icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />} onClick={close} />
        <div className="v3-fl-in">
          <MagnifyingGlassIcon aria-hidden="true" className="v3-ic-s" />
          <input
            ref={input}
            type="search"
            aria-label={label}
            placeholder="Find"
            disabled={waiting}
            value={find}
            onChange={(event) => onChange({ find: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || (!find && !open)) return;
              event.preventDefault();
              if (find) onChange({ find: '' });
              else close();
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
      </div>
    </>
  );
}

/** The one Filters control: Key, Tempo, Theme and Sort, and for editors Missing and Archived, in a box under it. */
function Filters({ address, onChange, facets, canEdit, waiting }: Required<Pick<SongsToolsProps, 'address' | 'onChange' | 'facets' | 'canEdit' | 'waiting'>>) {
  const [asked, setOpen] = useState(false);
  const open = asked && !waiting;
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const boxId = useId();
  const { key, tempo, theme, sort, missing, archived } = address;
  const on = filtersOn(address);

  /** Its menus are drawn outside the box. */
  const isOurs = (target: EventTarget | null) => target instanceof Element && Boolean(wrap.current?.contains(target) || target.closest('[role="menu"]'));

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!isOurs(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    const onFocusIn = ({ target }: FocusEvent) => {
      // Safari gives a pressed button no focus: it goes to the page's main, around the box. That is not leaving it.
      if (!isOurs(target) && !(target as Node).contains(wrap.current)) setOpen(false);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const item = <N extends keyof SongsAddress>(name: N, value: SongsAddress[N] & string, label: ReactNode): MenuItem => ({
    id: value || 'any',
    label,
    selected: address[name] === value,
    onSelect: () => onChange({ [name]: value }),
  });

  return (
    <div className="sg-filters" ref={wrap}>
      <Button
        ref={button}
        className="sg-tool"
        aria-label={on ? `Filters, ${on} on` : 'Filters'}
        aria-expanded={open}
        aria-controls={open ? boxId : undefined}
        disabled={waiting}
        icon={<AdjustmentsHorizontalIcon aria-hidden="true" className="v3-ic" />}
        onClick={() => setOpen(!open)}
      >
        <span className="sg-tool-w">Filters</span>
        {on ? <span className="sg-on">{on}</span> : null}
      </Button>
      {open ? (
        <div id={boxId} className="v3-pop sg-filters-b" role="group" aria-label="Show only">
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
                shown={missing ? 'No ' + gapWord(missing) : undefined}
                items={[
                  item('missing', '', 'Nothing chosen'),
                  ...GAPS.map((gap) => item('missing', gap, counted(gapWord(gap)[0].toUpperCase() + gapWord(gap).slice(1), facets.missing?.[gap]))),
                ]}
              />
              <button type="button" className="v3-fl-chip v3-fl-chip-last" aria-pressed={archived} onClick={() => onChange({ archived: !archived })}>
                Archived
              </button>
            </>
          ) : null}
          {isFiltering(address) ? (
            <Button
              variant="quiet"
              className="sg-filters-c"
              onClick={() => {
                onChange(CLEARED);
                setOpen(false);
                button.current?.focus();
              }}
            >
              Clear filter
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** What the Songs header row holds on its right: Find, Filters, and New song for a person who can add one. */
export function SongsTools({ address, onChange, facets, canEdit, waiting = false, onNew, newRef, online = true, findLabel = 'Find songs', findOnly = false }: SongsToolsProps) {
  const reasonId = useId();
  return (
    <>
      <Find find={address.find} label={findLabel} onChange={onChange} waiting={waiting} />
      {findOnly ? null : <Filters address={address} onChange={onChange} facets={facets} canEdit={canEdit} waiting={waiting} />}
      {onNew ? (
        <>
          <Button
            ref={newRef}
            variant="primary"
            className="sg-tool sg-new"
            icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
            disabled={!online}
            title={online ? undefined : OFFLINE_NOTE}
            aria-describedby={online ? undefined : reasonId}
            onClick={onNew}
          >
            <span className="sg-tool-w">New song</span>
          </Button>
          {online ? null : <VisuallyHidden id={reasonId}>{OFFLINE_NOTE}</VisuallyHidden>}
        </>
      ) : null}
    </>
  );
}
