'use client';

import { useCallback, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowLeftIcon } from '@heroicons/react/24/outline';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import type { SongRefusal } from '@/lib/v3/songs/types';
import { OfflineStrip } from '@/v3/roster/OfflineStrip';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button, MiniLoading, Note, SegmentedSwitch } from '@/v3/ui';
import { ARTISTS, sameList, type SongsAddress } from './view';

/** What the two lists of Songs, the songs and their artists, have in common. */

export const SUB = 'One library for every campus';
/** A song opens in a window over the list from here, and as a page of its own under it. */
const WINDOW_MIN_WIDTH = 900;
const PHONE_MAX_WIDTH = 599;
export const WINDOW = `(min-width: ${WINDOW_MIN_WIDTH}px)`;
export const PHONE = `(max-width: ${PHONE_MAX_WIDTH}px)`;
/** Room for the tall bar of letters: under the window's width, and not on a phone on its side. */
const TALL_MIN_HEIGHT = 560;
export const TALL = `(max-width: ${WINDOW_MIN_WIDTH - 1}px) and (min-height: ${TALL_MIN_HEIGHT}px)`;

const media = (query: string) => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : null);

/** `fallback`: on the server, and where widths cannot be asked. */
export function useMedia(query: string, fallback: boolean): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = media(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => media(query)?.matches ?? fallback,
    () => fallback,
  );
}

/** Another page, filter, sort or search starts at its first row, so that row is not left under the bars. */
export function useListTop(address: SongsAddress, shown: boolean) {
  const last = useRef<SongsAddress | null>(null);
  useLayoutEffect(() => {
    if (!shown) return;
    const was = last.current;
    last.current = address;
    if (was && !sameList(was, address) && window.scrollY > 0) window.scrollTo(0, 0);
  }, [address, shown]);
}

/** "9:41AM" */
export const clock = (at: Date) => at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '');

export function Frame({ online, loadedAt, sub, tools, children }: { online: boolean; loadedAt?: string; sub: string; tools: ReactNode; children: ReactNode }) {
  return (
    <>
      {online ? null : <OfflineStrip loadedAt={loadedAt} />}
      <PageHeader title="Songs" sub={sub} actions={tools} slim />
      <div className="v3-page v3-svcs sg-page">{children}</div>
    </>
  );
}

export const LOADING = <MiniLoading label="Loading songs" rows={8} />;

/** What a page that was not read says, with its way to ask again. */
export function NotRead({ what, refusal, onRetry }: { what: string; refusal: SongRefusal | null | undefined; onRetry: () => void }) {
  return (
    <div className="v3-svcs-err" role="alert">
      <Note tone="bad">
        {refusal?.error === SIGNED_OUT_MESSAGE ? (
          <span>{refusal.error}</span>
        ) : (
          <span>
            <b>{what}</b> Check your connection and try again.
          </span>
        )}
      </Note>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}

/** Songs or their artists, and over the songs of one artist the way back to all of them. */
export function ListSwitch({ value, onChange, artist }: {
  value: SongsAddress['view'];
  onChange: (view: SongsAddress['view']) => void;
  /** The songs are this artist's alone. */
  artist?: { name: string; onAll: () => void };
}) {
  return (
    <div className="sg-switch">
      <SegmentedSwitch
        label="Show"
        options={[
          { value: 'songs', label: 'Songs' },
          { value: 'artists', label: ARTISTS.tab },
        ]}
        value={value}
        onChange={onChange}
      />
      {artist ? (
        <div className="sg-artist">
          <Button variant="quiet" className="sg-artist-all" icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />} onClick={artist.onAll}>
            {ARTISTS.all}
          </Button>
          <h2 className="sg-artist-n">{artist.name}</h2>
        </div>
      ) : null}
    </div>
  );
}
