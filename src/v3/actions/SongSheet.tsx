'use client';

import { ArchiveBoxIcon, DocumentTextIcon, MusicalNoteIcon, PlayCircleIcon } from '@heroicons/react/24/outline';
import { Button, Dialog, Note, Spinner, Tag } from '@/v3/ui';
import type { SongDetails } from '@/types/Song';
import type { ServiceActionsApi } from './types';
import { useLoad } from './useLoad';
import { currentServiceKeys } from '@/v3/songs/key/model';
import { safeHref } from '@/lib/safeHref';

function Facts({
  song,
  fallbackKey,
  fallbackBpm,
  activityTitle,
  songKeys,
}: {
  song: Partial<SongDetails>;
  fallbackKey?: string;
  fallbackBpm?: string | number;
  activityTitle?: string;
  songKeys?: string;
}) {
  const playedKey = currentServiceKeys({ songKeys, titleText: activityTitle ?? '' }).text || undefined;
  const facts: Array<[string, string | undefined, boolean?]> = [
    ['Key for this service', playedKey],
    ['Original key', song.key ?? fallbackKey, true],
    ['BPM', song.bpm ?? (fallbackBpm === undefined ? undefined : String(fallbackBpm))],
    ['Time', song.timeSignature],
    ['CCLI', song.ccli],
  ];
  const shown = facts.filter((fact): fact is [string, string, boolean?] => Boolean(fact[1]));
  if (shown.length === 0) return null;
  return (
    <dl className="v3-act-facts">
      {shown.map(([label, value, muted]) => (
        <div key={label} className={muted ? 'v3-act-fact v3-act-small v3-muted' : 'v3-act-fact'}>
          <dt className="v3-muted">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The sections without the version note, which is shown under the artist. Only that one whole line goes, and a section it leaves empty. */
function withoutNote({ sections, versionNote }: Pick<SongDetails, 'sections' | 'versionNote'>): SongDetails['sections'] {
  const [first, ...rest] = sections;
  const lines = first?.content.split(/\r?\n/) ?? [];
  const at = versionNote ? lines.findIndex((line) => line.trim() === versionNote) : -1;
  if (at < 0) return sections;
  const content = lines.filter((_, index) => index !== at).join('\n').trim();
  return content ? [{ ...first, content }, ...rest] : rest;
}

/**
 * Song detail sheet (M37): artist, key, BPM, time and CCLI, the chord chart and vocal part files,
 * and the lyrics by section. The key and BPM the activity already shows are used while Rock loads.
 */
export function SongSheet({
  songId,
  activityTitle,
  songKeys,
  title,
  songKey,
  bpm,
  api,
  onClose,
  libraryHref,
  archived = false,
}: {
  songId: number | string;
  activityTitle?: string;
  /** Stored SONGKEYS for this activity: read before the title (final review H2). */
  songKeys?: string;
  title: string;
  songKey?: string;
  bpm?: string | number;
  api: Pick<ServiceActionsApi, 'loadSong'>;
  onClose: () => void;
  /** The song's own page in Songs (issue 669). */
  libraryHref?: string;
  /** The song is archived in Songs (issue 669). */
  archived?: boolean;
}) {
  const loaded = useLoad(() => api.loadSong({ songId, title }), `${songId}`);
  const state = loaded.state;
  const song = state.status === 'ready' && state.data.success ? state.data.song : null;
  const youtubeHref = song?.youtubeUrl ? safeHref(song.youtubeUrl) : null;

  let body;
  if (state.status === 'loading') {
    body = (
      <>
        <Facts activityTitle={activityTitle} songKeys={songKeys} song={{}} fallbackKey={songKey} fallbackBpm={bpm} />
        <p className="v3-act-status" role="status">
          <Spinner /> Loading song
        </p>
      </>
    );
  } else if (state.status === 'error' || !state.data.success) {
    body = (
      <div role="alert">
        <Facts activityTitle={activityTitle} songKeys={songKeys} song={{}} fallbackKey={songKey} fallbackBpm={bpm} />
        <Note tone="bad">
          <b>Could not load this song.</b> Check your connection and try again.
        </Note>
        <div className="v3-act-gap">
          <Button onClick={loaded.retry}>Try again</Button>
        </div>
      </div>
    );
  } else if (!song) {
    body = (
      <>
        <Facts activityTitle={activityTitle} songKeys={songKeys} song={{}} fallbackKey={songKey} fallbackBpm={bpm} />
        <p className="v3-muted">This song is not in the Rock song library, so there are no chords or lyrics to show.</p>
      </>
    );
  } else {
    body = (
      <>
        {song.artist ? <p className="v3-muted">{song.artist}</p> : null}
        {song.version ? <p className="v3-muted">{song.version}</p> : null}
        {song.versionNote ? <p className="v3-muted">{song.versionNote}</p> : null}
        {archived ? (
          <p className="v3-act-gap">
            <Tag tone="quiet" icon={<ArchiveBoxIcon aria-hidden="true" className="v3-ic-s" />}>
              Archived in Songs
            </Tag>
          </p>
        ) : null}
        <Facts activityTitle={activityTitle} songKeys={songKeys} song={song} fallbackKey={songKey} fallbackBpm={bpm} />
        {youtubeHref ? (
          <div className="v3-act-files">
            <a className="v3-btn" href={youtubeHref} target="_blank" rel="noopener noreferrer">
              <PlayCircleIcon aria-hidden="true" className="v3-ic" />
              Watch on YouTube
            </a>
          </div>
        ) : null}
        {song.sheetMusicLinks.length > 0 ? (
          <div className="v3-act-files">
            {song.sheetMusicLinks.map((link) => {
              const href = safeHref(link.url);
              return href ? (
                <a key={link.url} className="v3-btn" href={href} target="_blank" rel="noopener noreferrer">
                  <DocumentTextIcon aria-hidden="true" className="v3-ic" />
                  {link.label}
                </a>
              ) : null;
            })}
          </div>
        ) : null}
        {withoutNote(song).map((section, index) => (
          <div key={index} className="v3-act-song-sec">
            <div className="v3-act-small v3-muted v3-act-bold">{section.title}</div>
            <p className="v3-act-lyrics">{section.content}</p>
          </div>
        ))}
      </>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={song?.title || title}
      footer={
        libraryHref && song ? (
          <a className="v3-btn v3-btn-quiet" href={libraryHref}>
            <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
            Open in Songs
          </a>
        ) : undefined
      }
    >
      {body}
    </Dialog>
  );
}
