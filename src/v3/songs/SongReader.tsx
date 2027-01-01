'use client';

import { ChevronDownIcon, ChevronRightIcon, DocumentTextIcon, PencilIcon, PlayCircleIcon } from '@heroicons/react/24/outline';
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { safeHref } from '@/lib/safeHref';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import type { SongAnswer, SongHistoryAnswer, SongPage, SongService } from '@/lib/v3/songs/types';
import { isIsoDate } from '@/lib/v3/schedule/scheduleRule';
import { CAMPUS_NAMES, formatDayMonth } from '@/v3/services/model';
import { toneOf } from '@/v3/services/filter/tone';
import { Button, cx, EmptyValue, MiniLoading, Note, Spinner } from '@/v3/ui';
import { SongPaneBar, type PaneBarRefs } from './SongPaneBar';
import type { OpenSong } from './SongsScreen';
import { useAnswer } from './useAnswer';
import { OFFLINE_NOTE } from './view';

const WEEKDAY_UPPER = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const CAMPUSES: readonly RunsheetCampusCode[] = ['MNL', 'BNE', 'SEL'];
const PAST_PREVIEW = 5;
const SAFE_YOUTUBE_ID = /^[a-zA-Z0-9_-]{6,32}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/** Extracts a validated YouTube video ID from explicit video URLs only; rejects channel/non-video paths. */
function youtubeIdOf(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);
  let candidate: string | null = null;
  if (host === 'youtu.be') {
    candidate = segments.length === 1 ? segments[0] : null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments[0] === 'watch') candidate = parsed.searchParams.get('v');
    else if (segments.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(segments[0])) candidate = segments[1];
  }
  return candidate && SAFE_YOUTUBE_ID.test(candidate) ? candidate : null;
}

/** Formats campus and service time without trailing spaces or dangling separators. */
function ServiceWhere({ campus, time }: { campus: RunsheetCampusCode | null; time: string }) {
  if (campus && time) {
    return (
      <>
        <b>{campus}</b> {time}
      </>
    );
  }
  if (campus) return <b>{campus}</b>;
  return <>{time}</>;
}

/** "6 Dec 2026" — always includes the year. */
function formatFullDate(iso: string): string {
  if (!isIsoDate(iso)) return iso;
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function DayDate({ iso, fullYear, currentYear }: { iso: string; fullYear?: boolean; currentYear: number }) {
  if (!isIsoDate(iso)) return <span className="sg-date">{iso}</span>;
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  const day = WEEKDAY_UPPER[dow];
  return (
    <span className="sg-date">
      <span className={cx('sg-day', dow === 6 && 'sg-sat', dow === 0 && 'sg-sun')}>{day}</span>{' '}
      {fullYear ? formatFullDate(iso) : formatDayMonth(iso, currentYear)}
    </span>
  );
}

/** Service key: always bold "Key A", or the muted dash when absent. Never shares a word or weight with "Original key". */
function ServiceKey({ value }: { value: string | undefined }) {
  if (!value) {
    return (
      <span className="sg-k">
        <EmptyValue label="Key not recorded" />
      </span>
    );
  }
  return (
    <span className="sg-k">
      <b>Key {value}</b>
    </span>
  );
}

/** YouTube player: shows a dark preview button until the first tap, then mounts youtube-nocookie.com. */
function Video({ videoId, title, artist }: { videoId: string; title: string; artist?: string }) {
  const [playing, setPlaying] = useState(false);
  if (playing) {
    return (
      <div className="sg-yt sg-yt-on">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`}
          title={`${title} on YouTube`}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }
  return (
    <button
      type="button"
      className="sg-yt"
      aria-label={`Play ${title} on YouTube`}
      onClick={() => setPlaying(true)}
    >
      <span className="sg-yt-t">
        {title}
        {artist ? <span> · {artist}</span> : null}
      </span>
      <PlayCircleIcon aria-hidden="true" className="sg-yt-play" />
      <span className="sg-yt-brand">YouTube</span>
    </button>
  );
}

export interface SongReaderProps extends PaneBarRefs {
  open: OpenSong;
  loadSong: (songId: number) => Promise<SongAnswer>;
  loadHistory: (songId: number) => Promise<SongHistoryAnswer>;
  year: number;
  /** Fixtures only: opens the Sung section on the first song rendered. */
  initialSungOpen?: boolean;
  editRef?: RefObject<HTMLButtonElement | null>;
}

/**
 * One song (issue 669, part 1): dark green top bar, facts, themes, chord sheets, closed Sung line
 * that loads history on first opening, lyrics as plain text, YouTube player on first tap, and the
 * small last line. Edit, for people who can, opens the form in its place.
 */
export function SongReader({ open, loadSong, loadHistory, year, initialSungOpen = false, ...refs }: SongReaderProps) {
  const initialSongId = useRef(open.songId);
  return (
    <SongReaderBody
      key={open.songId}
      open={open}
      loadSong={loadSong}
      loadHistory={loadHistory}
      year={year}
      startSungOpen={initialSungOpen && open.songId === initialSongId.current}
      {...refs}
    />
  );
}

function SongReaderBody({
  open,
  loadSong,
  loadHistory,
  year,
  startSungOpen,
  backRef,
  closeRef,
  headingRef,
  headingId,
  editRef,
}: Omit<SongReaderProps, 'initialSungOpen'> & { startSungOpen: boolean }) {
  const { songId, song: listSong, usage, summary, online, version, saved, pages, onClose, onEdit } = open;
  const [songAttempt, setSongAttempt] = useState(0);
  const [sungOpen, setSungOpen] = useState(startSungOpen);
  const [historyAsked, setHistoryAsked] = useState(startSungOpen);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [campus, setCampus] = useState<RunsheetCampusCode | null>(null);
  const [showAll, setShowAll] = useState(false);

  const sungLabelId = useId();
  const sungPanelId = useId();
  const lyricsId = useId();
  const videoLabelId = useId();
  const offlineId = useId();

  const songAnswer = useAnswer(saved ? null : () => loadSong(songId), `${version} ${songAttempt}`);
  const historyAnswer = useAnswer(historyAsked ? () => loadHistory(songId) : null, `${version} ${historyAttempt}`);

  const answered = saved ?? (songAnswer?.ok ? songAnswer.song : undefined);
  useEffect(() => {
    if (answered) pages?.set(answered.id, answered);
  }, [answered, pages]);
  // While the song is read again it stays as it was read last, with its place and a playing video.
  const page: SongPage | undefined = answered ?? (songAnswer ? undefined : pages?.get(songId));
  const title = page?.title ?? listSong?.title ?? 'Song';
  const artist = page ? (page.artist ?? 'No artist yet') : listSong ? (listSong.artist ?? 'No artist yet') : undefined;

  const toggleSung = () => {
    const next = !sungOpen;
    setSungOpen(next);
    if (next && !historyAsked) setHistoryAsked(true);
  };

  let body;
  if (!page && songAnswer === undefined) {
    body = <MiniLoading label="Loading song" rows={4} />;
  } else if (!page) {
    const refused = songAnswer?.ok ? undefined : songAnswer;
    if (refused?.notFound) {
      body = <Note>This song is not in the library.</Note>;
    } else {
      body = (
        <div role="alert" className="v3-svcs-err">
          <Note tone="bad">
            {refused?.error === SIGNED_OUT_MESSAGE ? (
              <span>{refused.error}</span>
            ) : (
              <span>
                <b>Could not load this song.</b> Check your connection and try again.
              </span>
            )}
          </Note>
          <Button onClick={() => setSongAttempt((n) => n + 1)}>Try again</Button>
        </div>
      );
    }
  } else {
    const song = page;
    const facts: Array<[string, string | undefined]> = [
      ['Original key', song.key],
      ['BPM', song.bpm],
      ['Time', song.time],
      ['CCLI', song.ccli],
    ];
    const sheets = song.sheets
      .map((sheet) => {
        const href = safeHref(sheet.url);
        return href ? { label: sheet.label, href } : null;
      })
      .filter((sheet): sheet is { label: string; href: string } => sheet !== null);
    const videoId = youtubeIdOf(song.youtubeUrl);

    const sungCount = summary?.sung ?? 0;
    const comingCount = summary?.coming ?? 0;
    // Keep the Sung button mounted if the user already opened it before usage resolved.
    const neverSung = usage === 'ready' && sungCount === 0 && comingCount === 0 && !sungOpen && !historyAsked;
    const sungHeading =
      usage !== 'ready'
        ? 'Sung'
        : sungCount > 0
          ? `Sung ${sungCount} ${sungCount === 1 ? 'time' : 'times'}`
          : 'Not sung yet';
    const sungSub =
      usage === 'failed'
        ? 'number not loaded'
        : usage === 'loading'
          ? ''
          : summary?.last
            ? `last ${formatFullDate(summary.last.date)}`
            : comingCount > 0
              ? `${comingCount} coming`
              : '';

    const history = historyAnswer?.ok ? historyAnswer.history : undefined;
    const byCampus = history
      ? CAMPUSES.map((code) => [code, history.past.filter((use) => use.campus === code).length] as const).filter(([, count]) => count > 0)
      : [];
    const filteredPast = history ? history.past.filter((use) => !campus || use.campus === campus) : [];
    const shownPast = showAll ? filteredPast : filteredPast.slice(0, PAST_PREVIEW);

    const serviceRow = (use: SongService, fullYear: boolean) => (
      <li key={`${use.serviceId}:${use.date}`}>
        <a className="sg-use" href={`/services/${use.serviceId}`}>
          <DayDate iso={use.date} fullYear={fullYear} currentYear={year} />
          <span className="sg-use-w">
            <ServiceWhere campus={use.campus} time={use.time} />
          </span>
          <span className="sg-use-n v3-muted">{use.name}</span>
          <ServiceKey value={use.key} />
          <ChevronRightIcon aria-hidden="true" className="v3-ic-s sg-use-c" />
        </a>
      </li>
    );

    const footParts = [
      song.added ? `In the library since ${formatFullDate(song.added)}` : '',
      song.changed && song.changed !== song.added ? `Changed ${formatFullDate(song.changed)}` : '',
    ].filter(Boolean);

    body = (
      <>
        {song.archived ? (
          <Note>
            <span>
              <b>Archived.</b> Not offered for new picks. Services that used it still show it.
            </span>
          </Note>
        ) : onEdit ? (
          <div className="sg-acts">
            <Button ref={editRef} disabled={!online} aria-describedby={online ? undefined : offlineId} icon={<PencilIcon aria-hidden="true" className="v3-ic" />} onClick={onEdit}>
              Edit
            </Button>
            {online ? null : <span id={offlineId} className="v3-reason sg-reason">{OFFLINE_NOTE}</span>}
          </div>
        ) : null}

        <dl className="sg-facts">
          {facts.map(([label, value]) => (
            <div key={label} className="sg-fact">
              <dt className="v3-muted">{label}</dt>
              <dd>{value ?? <EmptyValue label="Not set" />}</dd>
            </div>
          ))}
        </dl>

        {song.themes.length > 0 ? (
          <p className="sg-themes sg-gap">
            {song.themes.map((theme) => (
              <span key={theme} className={cx('v3-pill', 'v3-tone-' + toneOf(theme))}>
                {theme}
              </span>
            ))}
          </p>
        ) : null}

        {sheets.length > 0 ? (
          <div className="sg-files">
            {sheets.map((sheet) => (
              <a key={sheet.href} className="v3-btn" href={sheet.href} target="_blank" rel="noopener noreferrer">
                <DocumentTextIcon aria-hidden="true" className="v3-ic" />
                {sheet.label}
              </a>
            ))}
          </div>
        ) : null}

        <section className="sg-sec" aria-labelledby={sungLabelId}>
          <h2 className="sg-h sg-sung-h">
            {neverSung ? (
              <span id={sungLabelId} className="sg-sung-t">
                Not sung yet
              </span>
            ) : (
              <button
                type="button"
                className="sg-sung-b"
                aria-expanded={sungOpen}
                aria-controls={sungPanelId}
                onClick={toggleSung}
              >
                <span id={sungLabelId}>{sungHeading}</span>
                {usage === 'loading' ? <Spinner className="sg-sung-w" /> : null}
                {sungSub ? <span className="sg-sung-sub v3-muted">{sungSub}</span> : null}
                <ChevronDownIcon aria-hidden="true" className="v3-ic-s sg-sung-c" />
              </button>
            )}
          </h2>
          {!sungOpen || neverSung ? null : (
            <div id={sungPanelId} className="sg-sung-list">
              {historyAnswer !== undefined && !history ? (
                <div role="alert" className="v3-svcs-err">
                  <Note tone="bad">
                    {historyAnswer && !historyAnswer.ok && historyAnswer.error === SIGNED_OUT_MESSAGE ? (
                      <span>{historyAnswer.error}</span>
                    ) : (
                      <span>
                        <b>Could not load where this song was sung.</b> Check your connection and try again.
                      </span>
                    )}
                  </Note>
                  <Button onClick={() => setHistoryAttempt((n) => n + 1)}>Try again</Button>
                </div>
              ) : !history ? (
                <MiniLoading label="Loading services" rows={3} />
              ) : (
                <>
                  {history.last ? (
                    <p className="sg-last">
                      Last <DayDate iso={history.last.date} fullYear currentYear={year} />
                      {history.last.campus || history.last.time ? (
                        <>
                          {' '}
                          · <ServiceWhere campus={history.last.campus} time={history.last.time} />
                        </>
                      ) : null}
                      {history.last.key ? (
                        <>
                          {' '}
                          · <ServiceKey value={history.last.key} />
                        </>
                      ) : null}
                    </p>
                  ) : history.coming.length === 0 ? (
                    <p className="v3-muted v3-small">It shows here once a service has it.</p>
                  ) : null}

                  {history.past.length > 0 && (history.keys.length > 0 || history.unrecorded > 0) ? (
                    <p className="sg-keys">
                      {history.keys.length > 0 ? (
                        <span className="sg-keys-l">
                          Played in{' '}
                          {history.keys.map((entry, index) => (
                            <Fragment key={entry.key}>
                              {index > 0 ? ' · ' : ''}
                              <span className="sg-nb">
                                <b>{entry.key}</b> ×{entry.count}
                                {entry.original ? <span className="v3-muted"> (original)</span> : null}
                              </span>
                            </Fragment>
                          ))}
                        </span>
                      ) : null}
                      {history.unrecorded > 0 ? (
                        <span className="v3-muted sg-keys-l">
                          Key not recorded for {history.unrecorded} older {history.unrecorded === 1 ? 'service' : 'services'}
                        </span>
                      ) : null}
                    </p>
                  ) : null}

                  {history.coming.length > 0 ? (
                    <>
                      <h3 className="sg-h3">Coming</h3>
                      <ul className="sg-uses">{history.coming.map((use) => serviceRow(use, true))}</ul>
                    </>
                  ) : null}

                  {history.past.length > 0 ? (
                    <>
                      <div className="sg-past-h">
                        <h3 className="sg-h3">Past</h3>
                        {byCampus.length > 1 ? (
                          <div className="sg-camp" role="group" aria-label="Campus">
                            {byCampus.map(([code, count]) => (
                              <button
                                key={code}
                                type="button"
                                className="v3-fl-chip"
                                title={CAMPUS_NAMES[code]}
                                aria-pressed={campus === code}
                                onClick={() => {
                                  setCampus(campus === code ? null : code);
                                  setShowAll(false);
                                }}
                              >
                                {code} <span className="sg-n">{count}</span>
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <ul className="sg-uses">{shownPast.map((use) => serviceRow(use, false))}</ul>
                      {filteredPast.length > PAST_PREVIEW ? (
                        <Button variant="quiet" className="sg-all" onClick={() => setShowAll((was) => !was)}>
                          {showAll ? 'Show fewer' : `Show all ${filteredPast.length}`}
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </>
              )}
            </div>
          )}
        </section>

        <section className="sg-sec" aria-labelledby={lyricsId}>
          <h2 id={lyricsId} className="sg-h">
            Lyrics
          </h2>
          {song.sections.length === 0 ? (
            <p className="v3-muted v3-small">No lyrics yet.</p>
          ) : (
            song.sections.map((section, index) => (
              <div key={index} className="sg-song-sec">
                <div className="sg-sec-t v3-muted">{section.title}</div>
                <p className="sg-lyrics">{section.content}</p>
              </div>
            ))
          )}
        </section>

        {videoId ? (
          <section className="sg-sec" aria-labelledby={videoLabelId}>
            <h2 id={videoLabelId} className="sg-h">
              Video
            </h2>
            <Video key={song.id} videoId={videoId} title={song.title} artist={song.artist} />
          </section>
        ) : null}

        {footParts.length > 0 ? <p className="sg-foot v3-muted">{footParts.join('. ')}.</p> : null}
      </>
    );
  }

  return (
    <>
      <SongPaneBar title={title} sub={artist} onClose={onClose} backRef={backRef} closeRef={closeRef} headingRef={headingRef} headingId={headingId} />
      <div className="sg-body">{body}</div>
    </>
  );
}
