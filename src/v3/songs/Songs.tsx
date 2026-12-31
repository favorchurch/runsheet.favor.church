'use client';
/** Issue 669 design mock: the Songs destination. Simulated only: nothing is read from or written to Rock. */
import { ArchiveBoxIcon, ArrowLeftIcon, ArrowUturnLeftIcon, ArrowsPointingInIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, DocumentTextIcon, EllipsisHorizontalIcon, PencilIcon, PlayCircleIcon, PlusIcon, MagnifyingGlassIcon, TrashIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { OfflineStrip } from '@/v3/roster/OfflineStrip';
import { AppShell } from '@/v3/shell/AppShell';
import { PageHeader } from '@/v3/shell/PageHeader';
import { LeaveDialog } from '@/v3/draft/ui/LeaveDialog';
import { Button, ConflictChoice, Dialog, EmptyValue, IconButton, Menu, MiniLoading, Note, Select, Spinner, Tag, TextField, Toast, cx } from '@/v3/ui';
import { toneOf } from '@/v3/services/filter/tone';
import '@/v3/services/services.css';
import '@/v3/roster/roster.css';
import '@/v3/actions/actions.css';
import '@/v3/draft/ui/draft.css';
import { SongSheet } from '@/v3/actions/SongSheet';
import './library.css';
import { CAMPUS_NAME, GAPS, MAJOR, MINOR, NOW, PEOPLE, SECTION_NAMES, TEMPO_LABEL, TIMES, gapsOf, norm, seed, shortDate, tempoOf, weekday, type Campus, type Section, type Service, type Song, type Use } from './data';

type Role = 'reader' | 'editor' | 'admin';
const USERS: Record<Role, { name: string; initials: string; campus: string; email: string }> = {
  admin: { name: PEOPLE.admin, initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' },
  editor: { name: PEOPLE.editor, initials: 'JR', campus: 'Manila', email: 'jo.reyes@example.org' },
  reader: { name: PEOPLE.reader, initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' },
};
const OFFLINE_NOTE = 'Songs need a connection.';
/** Scene: a service is running now, so the live Runsheet tab shows on Songs as on every screen. */
const liveReader = async () => [{ id: 5101, name: 'MNL 10 AM', title: 'Sunday Service', dateKey: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()), timeZone: 'Asia/Manila', campusName: 'Manila', window: { start: 0, end: 24 * 60 } }] as never;
const WIDE = 1180;

/* ---------- the address holds the view (Back steps through it) ---------- */
type Params = Record<string, string>;
const readParams = (): Params => Object.fromEntries(new URLSearchParams(window.location.search));
function useAddress(guard: React.MutableRefObject<(() => boolean) | null>) {
  const [params, setParams] = useState<Params | null>(null);
  const depth = useRef(0);
  const skip = useRef(false);
  useEffect(() => {
    setParams(readParams());
    const onPop = () => {
      if (skip.current) { skip.current = false; return; }
      // Unsaved changes: go forward to the edit again, and ask.
      if (guard.current?.()) { skip.current = true; window.history.go(1); return; }
      depth.current = Math.max(0, depth.current - 1);
      setParams(readParams());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [guard]);
  const go = useCallback((patch: Record<string, string | null>, how: 'push' | 'replace' = 'push') => {
    const next = { ...readParams() };
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === '') delete next[k]; else next[k] = v; }
    const q = new URLSearchParams(next).toString();
    window.history[how === 'push' ? 'pushState' : 'replaceState'](null, '', window.location.pathname + (q ? '?' + q : ''));
    if (how === 'push') depth.current += 1;
    setParams(next);
  }, []);
  /** Leaves the view the way Back does when this page opened it, or rewrites the address when it was opened by a link. */
  const back = useCallback((patch: Record<string, string | null>) => { if (depth.current > 0) window.history.back(); else go(patch, 'replace'); }, [go]);
  return [params, go, back] as const;
}
function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const m = window.matchMedia('(min-width: ' + WIDE + 'px)');
    const on = () => setWide(m.matches);
    on(); m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/* ---------- small parts ---------- */
const Dash = ({ label }: { label: string }) => <EmptyValue label={label} />;
function KeyPlayed({ use, song }: { use: Use; song: Song }) {
  if (!use.key) return <span className="sg-k"><Dash label="Key not recorded" /></span>;
  if (use.key === 'orig') return song.key ? <span className="sg-k v3-muted">original {song.key}</span> : <span className="sg-k"><Dash label="Key not recorded" /></span>;
  return <span className="sg-k"><b>Key {use.key}</b></span>;
}
function DayDate({ iso, year }: { iso: string; year?: boolean }) {
  const d = weekday(iso);
  return <span className="sg-date"><span className={cx('sg-day', d === 'Sat' && 'sg-sat', d === 'Sun' && 'sg-sun')}>{d.toUpperCase()}</span> {shortDate(iso, year)}</span>;
}
const ThemePill = ({ t }: { t: string }) => <span className={cx('v3-pill', 'v3-tone-' + toneOf(t))}>{t}</span>;

interface Stats { past: Use[]; coming: Use[]; last?: Use }
function statsOf(uses: Use[], id: number): Stats {
  const mine = uses.filter((u) => u.songId === id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const past = mine.filter((u) => u.date <= NOW);
  return { past, coming: mine.filter((u) => u.date > NOW).reverse(), last: past[0] };
}

/* ---------- the prototype ---------- */
export function SongsPrototype() {
  const guard = useRef<(() => boolean) | null>(null);
  const [params, go, back] = useAddress(guard);
  const wide = useWide();
  const [db, setDb] = useState(seed);
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo?: () => void; id: number } | null>(null);
  const [add, setAdd] = useState<Song | null>(null);
  const [combine, setCombine] = useState<number[] | null>(null);
  const [pickOther, setPickOther] = useState<Song | null>(null);
  const [dirty, setDirty] = useState(false);
  const [ask, setAsk] = useState<null | (() => void)>(null);
  const scrollBack = useRef(0);

  const state = params?.state ?? '';
  const role: Role = params?.as === 'reader' || params?.as === 'editor' ? params.as : 'admin';
  const me = USERS[role];
  const canEdit = role !== 'reader';
  const isAdmin = role === 'admin';
  const offline = state === 'offline';
  const songId = params?.song ? Number(params.song) : null;
  const editing = Boolean(params?.edit || params?.new);
  const open = songId !== null || Boolean(params?.new);

  useEffect(() => {
    if (!params || state === 'loading') return;
    const t = setTimeout(() => setLoaded(true), 450);
    return () => clearTimeout(t);
  }, [params, state]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((now) => (now?.id === toast.id ? null : now)), toast.undo ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => { if (!open && !wide && scrollBack.current) { const y = scrollBack.current; scrollBack.current = 0; requestAnimationFrame(() => window.scrollTo(0, y)); } }, [open, wide]);
  const say = (text: string, undo?: () => void) => setToast({ text, undo, id: Date.now() });

  // Leaving an edit with changes asks first, on every way out.
  const leave = (then: () => void) => { if (dirty) setAsk(() => then); else then(); };
  const armed = useCallback(() => { setAsk(() => () => window.history.back()); return true; }, []);
  guard.current = dirty ? armed : null;
  // Armed in the same tick as the first change: Back can arrive before the next render.
  const markDirty = useCallback((d: boolean) => { setDirty(d); guard.current = d ? armed : null; }, [armed, guard]);

  const stats = useMemo(() => new Map(db.songs.map((s) => [s.id, statsOf(db.uses, s.id)])), [db]);
  const active = useMemo(() => db.songs.filter((s) => !s.into && !s.archived), [db]);
  const doubles = useMemo(() => {
    const by = new Map<string, Song[]>();
    for (const s of active) by.set(norm(s.title), [...(by.get(norm(s.title)) ?? []), s]);
    return [...by.values()].filter((g) => g.length > 1);
  }, [active]);
  const doubleIds = useMemo(() => new Set(doubles.flat().map((s) => s.id)), [doubles]);
  // Scenes: a sheet open from the address, for the fixed states of the index.
  const did = useRef(false);
  useEffect(() => {
    if (!params || !loaded || did.current || !params.do) return;
    did.current = true;
    const s = db.songs.find((x) => x.id === Number(params.song));
    if (params.do === 'add' && s) setAdd(s);
    if (params.do === 'pick' && s) setPickOther(s);
    if (params.do === 'combine') { const g = (s && doubles.find((x) => x.some((y) => y.id === s.id))) || doubles[0]; if (g) setCombine(g.map((x) => x.id)); }
  }, [params, loaded, db, doubles]);

  if (!params) return null;

  const show = params.show ?? '';
  const q = (params.q ?? '').trim().toLowerCase();
  const sort = params.sort ?? 'az';
  const sorter = (a: Song, b: Song) => {
    if (sort === 'last') return (stats.get(b.id)!.last?.date ?? '').localeCompare(stats.get(a.id)!.last?.date ?? '') || a.title.localeCompare(b.title);
    if (sort === 'most') return stats.get(b.id)!.past.length - stats.get(a.id)!.past.length || a.title.localeCompare(b.title);
    if (sort === 'new') return b.added.localeCompare(a.added);
    return a.title.localeCompare(b.title) || a.id - b.id;
  };
  const base = show === 'archived' ? db.songs.filter((s) => s.archived || s.into) : show === 'doubles' ? active.filter((s) => doubleIds.has(s.id)) : active;
  const rows = (state === 'empty' ? [] : base).filter((s) =>
    (!q || [s.title, s.artist, s.ccli, s.themes.join(' '), s.sections.map((x) => x.content).join(' ')].join(' ').toLowerCase().includes(q)) &&
    (!params.key || (params.key === 'none' ? !s.key : s.key === params.key)) &&
    (!params.tempo || tempoOf(s.bpm) === params.tempo) &&
    (!params.theme || s.themes.includes(params.theme)) &&
    (!params.missing || GAPS.find(([n]) => n === params.missing)?.[1](s)),
  ).sort(sorter);
  const filtering = Boolean(q || show || params.key || params.tempo || params.theme || params.missing);
  const clear = () => go({ q: null, show: null, key: null, tempo: null, theme: null, missing: null });
  const song = songId !== null ? db.songs.find((s) => s.id === songId) ?? null : null;

  const openSong = (id: number) => leave(() => {
    setDirty(false); guard.current = null;
    if (!open && !wide) scrollBack.current = window.scrollY;
    go({ song: String(id), edit: null, new: null }, open ? 'replace' : 'push');
    if (!wide) window.scrollTo(0, 0);
  });
  const closeSong = () => leave(() => {
    setDirty(false); guard.current = null;
    back({ song: null, edit: null, new: null });
  });
  const patchSong = (id: number, patch: Partial<Song>) => setDb((d) => ({ ...d, songs: d.songs.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));

  const archive = (s: Song) => {
    patchSong(s.id, { archived: { at: NOW, by: me.name } });
    const c = stats.get(s.id)!.coming.length;
    say('Archived' + (c ? '. Still in ' + c + ' coming ' + (c === 1 ? 'service' : 'services') : ''), () => patchSong(s.id, { archived: undefined }));
  };
  const restore = (s: Song) => { patchSong(s.id, { archived: undefined }); say('Restored'); };
  const doCombine = (keep: Song, others: Song[], kept: Partial<Song>) => {
    const ids = others.map((o) => o.id);
    const moved = db.uses.filter((u) => ids.includes(u.songId)).length;
    const before: Partial<Song> = {}; for (const k of Object.keys(kept) as Array<keyof Song>) (before as Record<string, unknown>)[k] = keep[k];
    setDb((d) => ({
      ...d,
      songs: d.songs.map((s) => (s.id === keep.id ? { ...s, ...kept, combined: { at: NOW, by: me.name, ids, before, moved } } : ids.includes(s.id) ? { ...s, into: keep.id } : s)),
      uses: d.uses.map((u) => (ids.includes(u.songId) ? { ...u, from: u.songId, songId: keep.id } : u)),
    }));
    setCombine(null);
    go({ song: String(keep.id), show: null, edit: null }, open ? 'replace' : 'push');
    say('Combined ' + (ids.length + 1) + ' songs', () => undoCombine(keep.id));
  };
  const undoCombine = (keepId: number) => {
    setDb((d) => {
      const keep = d.songs.find((s) => s.id === keepId);
      if (!keep?.combined) return d;
      const { ids, before } = keep.combined;
      return {
        ...d,
        songs: d.songs.map((s) => (s.id === keepId ? { ...s, ...before, combined: undefined } : ids.includes(s.id) ? { ...s, into: undefined } : s)),
        uses: d.uses.map((u) => (u.from && ids.includes(u.from) ? { ...u, songId: u.from, from: undefined } : u)),
      };
    });
    say('Combine undone. The songs are separate again');
  };
  const addToService = (s: Song, service: Service, rowId: number | 'new', key: string) => {
    const id = Date.now();
    setDb((d) => ({
      ...d,
      uses: [...d.uses, { id, songId: s.id, date: service.date, campus: service.campus, time: service.time, name: service.name, venue: service.venue, key: key || 'orig' }],
      services: d.services.map((v) => (v.id !== service.id ? v : { ...v, rows: rowId === 'new' ? [...v.rows, { id, at: '', title: s.title, song: s.title }] : v.rows.map((r) => (r.id === rowId ? { ...r, song: s.title } : r)) })),
    }));
    setAdd(null);
    say('Added to ' + service.campus + ' ' + service.time + ', ' + shortDate(service.date), () => setDb((d) => ({ ...d, uses: d.uses.filter((u) => u.id !== id), services: d.services.map((v) => (v.id !== service.id ? v : service)) })));
  };
  const save = (draft: Song, isNew: boolean) => {
    setDirty(false); guard.current = null;
    if (isNew) {
      const id = Math.max(...db.songs.map((s) => s.id)) + 1;
      setDb((d) => ({ ...d, songs: [...d.songs, { ...draft, id, added: NOW }] }));
      go({ new: null, edit: null, song: String(id) }, 'replace');
      say('Song added for every campus');
    } else {
      patchSong(draft.id, { ...draft, changed: { at: NOW, by: me.name } });
      back({ edit: null });
      say('Saved for every campus');
    }
  };

  const total = active.length;
  const sub = state === 'error' ? 'One library for every campus' : loaded ? total + ' songs · one library for every campus' : 'One library for every campus';
  const paneOpen = open && (song !== null || Boolean(params.new));

  return (
    <AppShell user={me} rosterCount={1} current="songs" readLiveNav={state === 'live' ? liveReader : undefined} homeCampus={state === 'live' ? 'MNL' : null}>
      <div className="sg" data-pane={paneOpen ? '' : undefined}>
        <div className="sg-main">
          {offline ? <OfflineStrip loadedAt="9:41AM" /> : null}
          <PageHeader title="Songs" sub={sub} />
          <div className="v3-page v3-svcs sg-page">
            {state === 'error' ? (
              <div className="v3-svcs-err" role="alert">
                <Note tone="bad"><span><b>Could not load the songs.</b> Check your connection and try again.</span></Note>
                <Button onClick={() => go({ state: null }, 'replace')}>Try again</Button>
              </div>
            ) : (
              <>
                <Tools params={params} go={go} songs={active} canEdit={canEdit} isAdmin={isAdmin} doubles={doubles.length} waiting={!loaded} offline={offline}
                  onNew={() => leave(() => { setDirty(false); guard.current = null; if (!open && !wide) scrollBack.current = window.scrollY; go({ new: '1', song: null, edit: null }, open ? 'replace' : 'push'); if (!wide) window.scrollTo(0, 0); })} />
                {!loaded ? <MiniLoading label="Loading songs" rows={8} /> : rows.length === 0 ? (
                  <div className="v3-svcs-empty">
                    {filtering ? (
                      <>
                        <p className="v3-b">{show === 'doubles' ? 'No doubles. Every title is in the library once.' : show === 'archived' && !q ? 'No archived songs.' : 'No songs match' + (q ? ' “' + params.q + '”' : ' these filters') + '.'}</p>
                        <Button variant="quiet" className="v3-fl-clear" onClick={clear}>Clear filter</Button>
                      </>
                    ) : (
                      <>
                        <p className="v3-b">No songs yet.</p>
                        <p className="v3-small v3-muted">{canEdit ? 'New song adds the first one, for every campus.' : 'Songs your team adds appear here.'}</p>
                      </>
                    )}
                  </div>
                ) : (
                  <SongList rows={rows} stats={stats} selected={songId} onOpen={openSong} grouped={show === 'doubles' ? doubles : null} isAdmin={isAdmin} canEdit={canEdit} doubleIds={doubleIds} offline={offline}
                    onCombine={(ids) => setCombine(ids)} sort={sort} onSort={(s) => go({ sort: s === 'az' ? null : s }, 'replace')} songs={db.songs} />
                )}
              </>
            )}
          </div>
        </div>
        {paneOpen ? (
          <aside className="sg-pane" aria-label={song ? song.title : 'New song'}>
            {editing && canEdit ? (
              <Editor key={song?.id ?? 'new'} song={song} songs={active} state={state} offline={offline}
                onDirty={markDirty} onOpen={openSong}
                onCancel={() => leave(() => { setDirty(false); guard.current = null; back(params.new ? { new: null } : { edit: null }); })}
                onSave={save} />
            ) : song ? (
              <SongView song={song} stats={stats.get(song.id)!} songs={db.songs} role={role} offline={offline} state={state}
                onClose={closeSong} onEdit={() => go({ edit: '1' })} onAdd={() => setAdd(song)}
                onArchive={() => archive(song)} onRestore={() => restore(song)} onOpen={openSong}
                onCombine={() => { const g = doubles.find((x) => x.some((y) => y.id === song.id)); if (g) setCombine(g.map((x) => x.id)); else setPickOther(song); }}
                onUndoCombine={(id) => undoCombine(id)} />
            ) : null}
          </aside>
        ) : null}
      </div>
      {add ? <AddSheet song={add} services={db.services.filter((v) => isAdmin || v.campus === 'MNL')} multi={isAdmin} onClose={() => setAdd(null)} onAdd={addToService} /> : null}
      {combine ? <CombineSheet songs={combine.map((id) => db.songs.find((s) => s.id === id)!)} stats={stats} onClose={() => setCombine(null)} onCombine={doCombine} /> : null}
      {pickOther ? <PickOther song={pickOther} songs={active} onClose={() => setPickOther(null)} onPick={(o) => { setPickOther(null); setCombine([pickOther.id, o.id]); }} /> : null}
      {params.sheet && db.songs.find((s) => s.id === Number(params.sheet)) ? (() => {
        const s = db.songs.find((x) => x.id === Number(params.sheet))!;
        return (
          <SongSheet songId={s.id} title={s.title} songKey={s.key} bpm={s.bpm} archived={Boolean(s.archived)} libraryHref={'/songs?song=' + s.id + (role === 'admin' ? '' : '&as=' + role)} onClose={() => go({ sheet: null }, 'replace')}
            api={{ loadSong: async () => ({ success: true, song: { id: s.id, title: s.title, cleanTitle: s.title, artist: s.artist, key: s.key, bpm: s.bpm, timeSignature: s.time, ccli: s.ccli, rockUrl: '', sheetMusicLinks: s.sheets, sections: s.sections, youtubeUrl: s.youtube } }) }} />
        );
      })() : null}
      <LeaveDialog open={ask !== null} count={1} copy={{ title: 'Leave without saving?', body: 'Your changes to this song are not saved yet.' }} canSave={false}
        onKeep={() => setAsk(null)} onDiscard={() => { const then = ask; setAsk(null); setDirty(false); guard.current = null; then?.(); }} onSave={() => undefined} />
      {toast ? (
        <Toast key={toast.id} action={toast.undo ? <button type="button" onClick={() => { const u = toast.undo; setToast(null); u?.(); }}>Undo</button> : undefined}>{toast.text}</Toast>
      ) : null}
    </AppShell>
  );
}

/* ---------- the one tools line: filter box, filter words, New song ---------- */
function Tools({ params, go, songs, canEdit, isAdmin, doubles, waiting, offline, onNew }: { params: Params; go: (p: Record<string, string | null>, how?: 'push' | 'replace') => void; songs: Song[]; canEdit: boolean; isAdmin: boolean; doubles: number; waiting: boolean; offline: boolean; onNew: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const next = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
    setEdge((was) => (was.left === next.left && was.right === next.right ? was : next));
  }, []);
  useEffect(() => {
    const el = stripRef.current;
    const chosen = el?.querySelector<HTMLElement>('[aria-pressed="true"], .sg-chip-on');
    if (el && chosen && chosen.offsetLeft + chosen.offsetWidth > el.scrollLeft + el.clientWidth - 32) el.scrollLeft = chosen.offsetLeft + chosen.offsetWidth - el.clientWidth + 32;
  }, [params.show, params.key, params.tempo, params.theme, params.missing, waiting]);
  useEffect(() => {
    measure();
    const el = stripRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  });
  const count = <T extends string>(of: (s: Song) => T[]) => { const m = new Map<T, number>(); for (const s of songs) for (const k of of(s)) m.set(k, (m.get(k) ?? 0) + 1); return m; };
  const keys = count((s) => [s.key ?? 'none']);
  const themes = count((s) => s.themes);
  const tempos = count((s) => [tempoOf(s.bpm)]);
  const item = (param: string, value: string, label: ReactNode) => ({ id: value || 'any', label, selected: (params[param] ?? '') === value, onSelect: () => go({ [param]: value || null }) });
  const n = (c?: number) => <span className="sg-n">{c ?? 0}</span>;
  const chip = (param: string, word: string, shown: string | undefined, items: ReturnType<typeof item>[]) => (
    <Menu key={param} label={word} selectable viewportAnchored triggerClassName={cx('v3-fl-chip sg-chip', shown && 'sg-chip-on')}
      trigger={<>{shown ?? word}<ChevronDownIcon aria-hidden="true" className="sg-chev" /></>} items={items} />
  );
  const keyOrder = [...MAJOR, ...MINOR].filter((k) => keys.has(k));
  const typed = Boolean(params.q);
  const toggle = (name: string) => go({ show: params.show === name ? null : name });
  return (
    <div className="v3-svcs-tools">
      <div className="v3-fl" role="search" aria-label="Find songs" data-typed={typed ? '' : undefined}>
        <div className="v3-fl-in">
          <MagnifyingGlassIcon aria-hidden="true" className="v3-ic-s" />
          <input ref={inputRef} type="search" aria-label="Find songs" placeholder="Find" disabled={waiting} value={params.q ?? ''}
            onChange={(e) => go({ q: e.target.value }, 'replace')}
            onKeyDown={(e) => { if (e.key === 'Escape' && params.q) { e.preventDefault(); go({ q: null }, 'replace'); } }} />
          {typed ? <button type="button" className="v3-fl-x" aria-label="Clear" onClick={() => { go({ q: null }, 'replace'); inputRef.current?.focus(); }}><XMarkIcon aria-hidden="true" className="v3-ic-s" /></button> : null}
        </div>
        {waiting ? null : (
          <div className="v3-fl-strip" ref={stripRef} onScroll={measure} data-left={edge.left || undefined} data-right={edge.right || undefined} role="group" aria-label="Show only">
            {chip('key', 'Key', params.key ? (params.key === 'none' ? 'No original key' : 'Original ' + params.key) : undefined, [item('key', '', 'Any original key'), ...keyOrder.map((k) => item('key', k, <>{k} {n(keys.get(k))}</>)), item('key', 'none', <>Not set {n(keys.get('none'))}</>)])}
            {chip('tempo', 'Tempo', params.tempo ? TEMPO_LABEL[params.tempo] : undefined, [item('tempo', '', 'Any tempo'), item('tempo', 'slow', <>Slow, under 80 {n(tempos.get('slow'))}</>), item('tempo', 'mid', <>Mid, 80 to 120 {n(tempos.get('mid'))}</>), item('tempo', 'fast', <>Fast, over 120 {n(tempos.get('fast'))}</>), item('tempo', 'none', <>No BPM {n(tempos.get('none'))}</>)])}
            {chip('theme', 'Theme', params.theme, [item('theme', '', 'Any theme'), ...[...themes.keys()].sort().map((t) => item('theme', t, <>{t} {n(themes.get(t))}</>))])}
            {chip('sort', 'Sort', undefined, [['az', 'Title, A to Z'], ['last', 'Last sung'], ['most', 'Most sung'], ['new', 'Newest in the library']].map(([v, l]) => ({ id: v, label: l, selected: (params.sort ?? 'az') === v, onSelect: () => go({ sort: v === 'az' ? null : v }, 'replace') })))}
            {canEdit ? chip('missing', 'Missing', params.missing ? 'No ' + params.missing : undefined, [item('missing', '', 'Nothing chosen'), ...GAPS.map(([name, miss]) => item('missing', name, <>{name[0].toUpperCase() + name.slice(1)} {n(songs.filter(miss).length)}</>))]) : null}
            {isAdmin && doubles > 0 ? <button type="button" className="v3-fl-chip" aria-pressed={params.show === 'doubles'} onClick={() => toggle('doubles')}>Doubles <span className="sg-n">{doubles}</span></button> : null}
            {canEdit ? <button type="button" className="v3-fl-chip v3-fl-chip-last" aria-pressed={params.show === 'archived'} onClick={() => toggle('archived')}>Archived</button> : null}
          </div>
        )}
      </div>
      {canEdit ? (
        <div className="v3-svcs-acts">
          <Button variant="primary" className="v3-svcs-new" icon={<PlusIcon aria-hidden="true" className="v3-ic" />} disabled={waiting || offline} disabledReason={offline ? OFFLINE_NOTE : undefined} onClick={onNew}>New song</Button>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- the list: a table from 600, two-line rows under it ---------- */
function SongList({ rows, stats, selected, onOpen, grouped, isAdmin, canEdit, doubleIds, onCombine, sort, onSort, songs, offline }: { rows: Song[]; stats: Map<number, Stats>; selected: number | null; onOpen: (id: number) => void; grouped: Song[][] | null; isAdmin: boolean; canEdit: boolean; doubleIds: Set<number>; onCombine: (ids: number[]) => void; sort: string; onSort: (s: string) => void; songs: Song[]; offline: boolean }) {
  const groups: Array<{ head?: Song[]; rows: Song[] }> = grouped
    ? grouped.map((g) => ({ head: g, rows: rows.filter((r) => g.some((x) => x.id === r.id)) })).filter((g) => g.rows.length > 0)
    : [{ rows }];
  const th = (label: string, key?: string, cls?: string) => (
    <th scope="col" className={cls} aria-sort={key && sort === key ? (key === 'az' ? 'ascending' : 'descending') : undefined}>
      {key ? <button type="button" onClick={() => onSort(key)}>{label}{sort === key ? (key === 'az' ? <ChevronUpIcon aria-hidden="true" className="sg-chev" /> : <ChevronDownIcon aria-hidden="true" className="sg-chev" />) : null}</button> : label}
    </th>
  );
  const state = (s: Song) => (s.into ? 'Combined into ' + (songs.find((x) => x.id === s.into)?.title ?? 'another song') : s.archived ? 'Archived ' + shortDate(s.archived.at) : null);
  const head = (g: Song[]) => (
    <span className="sg-grp">
      <span><b>{g[0].title}</b> <span className="v3-muted">· {g.length} alike</span></span>
      {isAdmin ? <Button className="sg-btn-s" disabled={offline} icon={<ArrowsPointingInIcon aria-hidden="true" className="v3-ic-s" />} onClick={() => onCombine(g.map((x) => x.id))}>Combine</Button> : null}
    </span>
  );
  return (
    <>
      <div className="sg-tbl-wrap">
        <table className="sg-tbl">
          <thead>
            <tr>
              {th('Title', 'az')}{th('Artist', undefined, 'sg-c-artist')}{th('Original key')}{th('BPM')}{th('Time', undefined, 'sg-c-x')}{th('Themes', undefined, 'sg-c-x')}{th('Last sung', 'last')}{th('Sung', 'most', 'sg-num')}
            </tr>
          </thead>
          <tbody>
            {groups.map((g, gi) => (
              <Fragment key={gi}>
                {g.head ? <tr className="sg-grp-row"><td colSpan={8}>{head(g.head)}</td></tr> : null}
                {g.rows.map((s) => {
                  const st = stats.get(s.id)!;
                  const off = state(s);
                  return (
                    <tr key={s.id} className={cx(off && 'sg-off')} aria-selected={selected === s.id || undefined} onClick={() => onOpen(s.id)}>
                      <th scope="row">
                        <button type="button" className="sg-t" onClick={(e) => { e.stopPropagation(); onOpen(s.id); }}>{s.title}</button>
                        {off ? <span className="sg-mark">{off}</span> : canEdit && !grouped && doubleIds.has(s.id) ? <span className="sg-mark">Double</span> : null}
                        <span className="sg-under">{s.artist ?? ''}</span>
                      </th>
                      <td className="sg-c-artist">{s.artist ?? <Dash label="No artist" />}</td>
                      <td>{s.key ?? <Dash label="No original key" />}</td>
                      <td>{s.bpm ?? <Dash label="No BPM" />}</td>
                      <td className="sg-c-x">{s.time ?? <Dash label="No time signature" />}</td>
                      <td className="sg-c-x"><span className="sg-themes">{s.themes.length ? s.themes.map((t) => <ThemePill key={t} t={t} />) : <Dash label="No themes" />}</span></td>
                      <td>{st.last ? <>{shortDate(st.last.date)} <span className="v3-muted">· {st.last.campus}</span></> : <Dash label="Not sung yet" />}</td>
                      <td className="sg-num">{st.past.length || <Dash label="Not sung yet" />}</td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sg-rows">
        {groups.map((g, gi) => (
          <Fragment key={gi}>
            {g.head ? <div className="sg-grp-row">{head(g.head)}</div> : null}
            <ul className="v3-list">
              {g.rows.map((s) => {
                const st = stats.get(s.id)!;
                const off = state(s);
                const meta = [s.artist, s.key ? 'original ' + s.key : null, s.bpm ? s.bpm + ' BPM' : null].filter(Boolean).join(' · ');
                return (
                  <li key={s.id}>
                    <button type="button" className={cx('sg-row', off && 'sg-off')} onClick={() => onOpen(s.id)}>
                      <span className="sg-row-main">
                        <span className="v3-row-t">{s.title}{off ? null : canEdit && !grouped && doubleIds.has(s.id) ? <span className="sg-mark">Double</span> : null}</span>
                        <span className="v3-row-m">{off ?? (meta || 'No details yet')}</span>
                      </span>
                      <span className="sg-row-end">
                        {st.last ? <><span>{shortDate(st.last.date)}</span><span className="v3-muted">{st.last.campus} · {st.past.length}×</span></> : <span className="v3-muted">Not sung</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Fragment>
        ))}
      </div>
    </>
  );
}

/* ---------- one song ---------- */
function PaneBar({ title, sub, onClose, backLabel = 'Back to Songs', tools }: { title: ReactNode; sub?: ReactNode; onClose: () => void; backLabel?: string; tools?: ReactNode }) {
  return (
    <header className="v3-svc-top sg-bar">
      <div className="v3-svc-bar">
        <IconButton className="sg-back" label={backLabel} icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
        <div className="v3-svc-ttl">
          <h1>{title}</h1>
          {sub ? <p className="v3-svc-sub">{sub}</p> : null}
        </div>
        <div className="v3-svc-tools">
          {tools}
          <IconButton className="sg-x" label="Close" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
        </div>
      </div>
    </header>
  );
}

function SongView({ song, stats, songs, role, offline, state, onClose, onEdit, onAdd, onArchive, onRestore, onCombine, onUndoCombine, onOpen }: { song: Song; stats: Stats; songs: Song[]; role: Role; offline: boolean; state: string; onClose: () => void; onEdit: () => void; onAdd: () => void; onArchive: () => void; onRestore: () => void; onCombine: () => void; onUndoCombine: (id: number) => void; onOpen: (id: number) => void }) {
  const canEdit = role !== 'reader';
  const isAdmin = role === 'admin';
  const [campus, setCampus] = useState<Campus | null>(null);
  const [all, setAll] = useState(false);
  // Sung is one closed line. The number arrives on its own, the list of services is read on the first opening.
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<'wait' | 'ok' | 'fail'>('wait');
  const [list, setList] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const retried = useRef(false);
  useEffect(() => {
    setCampus(null); setAll(false); setCount('wait'); setList('idle'); retried.current = false;
    setOpen(state === 'songloading' || state === 'songerror' || new URLSearchParams(window.location.search).get('sung') === '1');
    if (state === 'countloading') return;
    const t = setTimeout(() => setCount(state === 'countfail' ? 'fail' : 'ok'), 300);
    return () => clearTimeout(t);
  }, [song.id, state]);
  useEffect(() => { if (open && list === 'idle') setList('loading'); }, [open, list]);
  useEffect(() => {
    if (list !== 'loading' || state === 'songloading') return;
    const t = setTimeout(() => setList(state === 'songerror' && !retried.current ? 'error' : 'ready'), 500);
    return () => clearTimeout(t);
  }, [list, state]);
  const into = song.into ? songs.find((s) => s.id === song.into) : null;
  const off = Boolean(song.archived || song.into);
  const past = stats.past.filter((u) => !campus || u.campus === campus);
  const byCampus = (['MNL', 'BNE', 'SEL'] as Campus[]).map((c) => [c, stats.past.filter((u) => u.campus === c).length] as const).filter(([, c]) => c > 0);
  const keyCount = new Map<string, number>();
  for (const u of stats.past) { const k = u.key === 'orig' ? song.key ?? '' : u.key ?? ''; keyCount.set(k, (keyCount.get(k) ?? 0) + 1); }
  const known = [...keyCount.entries()].filter(([k]) => k).sort((a, b) => b[1] - a[1]);
  const unknown = keyCount.get('') ?? 0;
  const shown = all ? past : past.slice(0, 5);
  const facts: Array<[string, string | undefined, string]> = [['Original key', song.key, 'Not set'], ['BPM', song.bpm, 'Not set'], ['Time', song.time, 'Not set'], ['CCLI', song.ccli, 'Not set']];
  const menu = [
    ...(song.combined ? [{ id: 'undo', label: 'Undo combine', icon: <ArrowUturnLeftIcon aria-hidden="true" className="v3-ic" />, onSelect: () => onUndoCombine(song.id) }] : []),
    { id: 'combine', label: 'Combine with another', icon: <ArrowsPointingInIcon aria-hidden="true" className="v3-ic" />, onSelect: onCombine },
    { id: 'archive', label: 'Archive', icon: <ArchiveBoxIcon aria-hidden="true" className="v3-ic" />, onSelect: onArchive, separatorBefore: true },
  ];
  const useRow = (u: Use) => (
    <li key={u.id}>
      <a className="sg-use" href={'/services/' + (500 + (u.id % 7) + 1)}>
        <DayDate iso={u.date} />
        <span className="sg-use-w"><b>{u.campus}</b> {u.time}</span>
        <span className="sg-use-n v3-muted">{u.name}</span>
        <KeyPlayed use={u} song={song} />
        <ChevronRightIcon aria-hidden="true" className="v3-ic-s sg-use-c" />
      </a>
    </li>
  );
  return (
    <>
      <PaneBar title={song.title} sub={song.artist ?? 'No artist yet'} onClose={onClose} />
      <div className="sg-body">
        {into ? (
          <Note>
            <span><b>Combined into “{into.title}”</b> on {shortDate(songs.find((s) => s.id === into.id)!.combined?.at ?? NOW)}. Services that used this song now show that one.</span>
            <div className="sg-note-acts">
              <Button className="sg-btn-s" onClick={() => onOpen(into.id)}>Open it</Button>
              {isAdmin ? <Button className="sg-btn-s" disabled={offline} onClick={() => onUndoCombine(into.id)}>Undo</Button> : null}
            </div>
          </Note>
        ) : song.archived ? (
          <Note>
            <span><b>Archived</b> {shortDate(song.archived.at)} by {song.archived.by}. Not offered for new picks. Services that used it still show it.</span>
            {isAdmin ? <div className="sg-note-acts"><Button className="sg-btn-s" disabled={offline} onClick={onRestore}>Restore</Button></div> : null}
          </Note>
        ) : canEdit ? (
          <div className="sg-acts">
            <Button variant="primary" disabled={offline} icon={<PlusIcon aria-hidden="true" className="v3-ic" />} onClick={onAdd}>Add to service</Button>
            <Button disabled={offline} icon={<PencilIcon aria-hidden="true" className="v3-ic" />} onClick={onEdit}>Edit</Button>
            {isAdmin && !offline ? <Menu label="More" viewportAnchored triggerClassName="v3-btn v3-btn-icon sg-more" trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />} items={menu} /> : null}
            {offline ? <span className="v3-reason sg-reason">{OFFLINE_NOTE}</span> : null}
          </div>
        ) : null}

        <dl className="v3-act-facts sg-facts">
          {facts.map(([label, value, none]) => (
            <div key={label} className="v3-act-fact">
              <dt className="v3-muted">{label}</dt>
              <dd>{value ?? <Dash label={none} />}</dd>
            </div>
          ))}
        </dl>
        {song.themes.length ? <p className="sg-themes sg-gap">{song.themes.map((t) => <ThemePill key={t} t={t} />)}</p> : null}
        {song.sheets.length ? (
          <div className="v3-act-files">
            {song.sheets.map((l) => <a key={l.url} className="v3-btn" href={l.url} onClick={(e) => e.preventDefault()}><DocumentTextIcon aria-hidden="true" className="v3-ic" />{l.label}</a>)}
          </div>
        ) : null}

        <section className="sg-sec" aria-labelledby="sg-sung">
          <h2 className="sg-h sg-sung-h">
            {count === 'ok' && stats.past.length === 0 && stats.coming.length === 0 ? <span id="sg-sung" className="sg-sung-t">Not sung yet</span> : (
              <button type="button" className="sg-sung-b" aria-expanded={open} aria-controls="sg-sung-list" onClick={() => setOpen(!open)}>
                <span id="sg-sung">{count !== 'ok' ? 'Sung' : stats.past.length ? 'Sung ' + stats.past.length + (stats.past.length === 1 ? ' time' : ' times') : 'Not sung yet'}</span>
                {count === 'wait' ? <Spinner className="sg-sung-w" /> : null}
                <span className="sg-sung-sub v3-muted">{count === 'fail' ? 'number not loaded' : count === 'wait' ? '' : stats.last ? 'last ' + shortDate(stats.last.date, true) : stats.coming.length + ' coming'}</span>
                <ChevronDownIcon aria-hidden="true" className="v3-ic-s sg-sung-c" />
              </button>
            )}
          </h2>
          {!open ? null : <div id="sg-sung-list" className="sg-sung-list">{list === 'error' ? (
            <div role="alert" className="v3-svcs-err"><Note tone="bad"><span><b>Could not load where this song was sung.</b> Check your connection and try again.</span></Note><Button onClick={() => { retried.current = true; setList('loading'); }}>Try again</Button></div>
          ) : list !== 'ready' ? <MiniLoading label="Loading services" rows={3} /> : (
            <>
              {stats.last ? (
                <p className="sg-last">Last <DayDate iso={stats.last.date} year /> · <b>{stats.last.campus}</b> {stats.last.time}{stats.last.key && !(stats.last.key === 'orig' && !song.key) ? <> · <KeyPlayed use={stats.last} song={song} /></> : null}</p>
              ) : stats.coming.length === 0 ? <p className="v3-muted v3-small">It shows here once a service has it.</p> : null}
              {stats.past.length ? (
                <p className="sg-keys">
                  {known.length ? <span className="sg-keys-l">Played in {known.map(([k, c], i) => <Fragment key={k}>{i ? ' · ' : ''}<span className="sg-nb"><b>{k}</b> ×{c}{k === song.key ? <span className="v3-muted"> (original)</span> : null}</span></Fragment>)}</span> : null}
                  {unknown ? <span className="v3-muted sg-keys-l">Key not recorded for {unknown} older {unknown === 1 ? 'service' : 'services'}</span> : null}
                </p>
              ) : null}
              {stats.coming.length ? (
                <>
                  <h3 className="sg-h3">Coming</h3>
                  <ul className="sg-uses">{stats.coming.map(useRow)}</ul>
                </>
              ) : null}
              {stats.past.length ? (
                <>
                  <div className="sg-past-h">
                    <h3 className="sg-h3">Past</h3>
                    {byCampus.length > 1 ? (
                      <div className="sg-camp" role="group" aria-label="Campus">
                        {byCampus.map(([c, count]) => (
                          <button key={c} type="button" className="v3-fl-chip" title={CAMPUS_NAME[c]} aria-pressed={campus === c} onClick={() => { setCampus(campus === c ? null : c); setAll(false); }}>{c} <span className="sg-n">{count}</span></button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <ul className="sg-uses">{shown.map(useRow)}</ul>
                  {past.length > 5 ? <Button variant="quiet" className="sg-all" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all ' + past.length}</Button> : null}
                </>
              ) : null}
            </>
          )}</div>}
        </section>

        <section className="sg-sec" aria-labelledby="sg-lyr">
          <h2 id="sg-lyr" className="sg-h">Lyrics</h2>
          {song.sections.length === 0 ? <p className="v3-muted v3-small">No lyrics yet.</p> : song.sections.map((s, i) => (
            <div key={i} className="v3-act-song-sec">
              <div className="v3-act-small v3-muted v3-act-bold">{s.title}</div>
              <p className="v3-act-lyrics">{s.content}</p>
            </div>
          ))}
        </section>

        {song.youtube ? (
          <section className="sg-sec" aria-labelledby="sg-vid">
            <h2 id="sg-vid" className="sg-h">Video</h2>
            <Video key={song.id} title={song.title} artist={song.artist} />
          </section>
        ) : null}

        <p className="sg-foot v3-muted">
          In the library since {shortDate(song.added, true)}{song.changed ? '. Changed ' + shortDate(song.changed.at) + ' by ' + song.changed.by : ''}.
          {song.combined ? <> Combined with {song.combined.ids.length} {song.combined.ids.length === 1 ? 'double' : 'doubles'} on {shortDate(song.combined.at)} by {song.combined.by}: {song.combined.moved} {song.combined.moved === 1 ? 'service' : 'services'} moved here.{isAdmin ? <> <button type="button" className="sg-link" onClick={() => onUndoCombine(song.id)}>Undo</button></> : null}</> : null}
        </p>
        {off ? null : <span />}
      </div>
    </>
  );
}

/** The song's YouTube video, in the page. The mock draws the player's first frame: the build loads YouTube's own player on the first tap. */
function Video({ title, artist }: { title: string; artist?: string }) {
  const [on, setOn] = useState(false);
  return (
    <button type="button" className="sg-yt" data-on={on || undefined} aria-label={(on ? 'Pause ' : 'Play ') + title + ' on YouTube'} onClick={() => setOn(!on)}>
      <span className="sg-yt-t">{title}{artist ? <span> · {artist}</span> : null}</span>
      {on ? <span className="sg-yt-note">YouTube plays here. Made-up link, so the mock shows no video.</span> : <PlayCircleIcon aria-hidden="true" className="sg-yt-play" />}
      <span className="sg-yt-brand">YouTube</span>
    </button>
  );
}

/* ---------- edit and new ---------- */
const BLANK: Song = { id: 0, title: '', themes: [], sheets: [], sections: [{ title: 'Verse 1', content: '' }], added: NOW };
const HEAD = /^\s*\[?((verse|chorus|bridge|pre-?chorus|tag|intro|outro)( ?\d+)?)\]?:?\s*$/i;
function splitLyrics(text: string): Section[] | null {
  const lines = text.replace(/\r/g, '').split('\n');
  if (lines.filter((l) => HEAD.test(l)).length < 2) return null;
  const out: Section[] = [];
  for (const line of lines) {
    const m = HEAD.exec(line);
    if (m) out.push({ title: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), content: '' });
    else if (out.length) out[out.length - 1].content += (out[out.length - 1].content ? '\n' : '') + line;
  }
  return out.map((s) => ({ ...s, content: s.content.trim() }));
}

function Editor({ song, songs, state, offline, onDirty, onCancel, onSave, onOpen }: { song: Song | null; songs: Song[]; state: string; offline: boolean; onDirty: (d: boolean) => void; onCancel: () => void; onSave: (s: Song, isNew: boolean) => void; onOpen: (id: number) => void }) {
  const isNew = !song;
  const [d, setD] = useState<Song>(() => state === 'invalid' && song ? { ...song, title: '', bpm: '7200', youtube: 'youtube.example/watch', sections: song.sections.map((s) => ({ ...s })), sheets: song.sheets.map((s) => ({ ...s })) } : song ? { ...song, sections: song.sections.map((s) => ({ ...s })), sheets: song.sheets.map((s) => ({ ...s })) } : BLANK);
  const [theme, setTheme] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>(() => (state === 'invalid' ? { title: 'Give the song a title.', bpm: 'A number from 30 to 300.', youtube: 'Start the link with https://' } : {}));
  const [phase, setPhase] = useState<'idle' | 'saving' | 'failed' | 'conflict'>('idle');
  const [tries, setTries] = useState(0);
  const [mine, setMine] = useState(true);
  const first = useRef(JSON.stringify(d));
  useEffect(() => { if (song && song.sections.length === 0) { const withOne = { ...d, sections: [{ title: 'Verse 1', content: '' }] }; first.current = JSON.stringify(withOne); setD(withOne); } /* eslint-disable-next-line */ }, []);
  const dirty = JSON.stringify(d) !== first.current;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const set = (patch: Partial<Song>) => { setD((x) => ({ ...x, ...patch })); if (phase === 'failed') setPhase('idle'); };
  const setSection = (i: number, patch: Partial<Section>) => set({ sections: d.sections.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const move = (i: number, by: number) => { const next = [...d.sections]; const [x] = next.splice(i, 1); next.splice(i + by, 0, x); set({ sections: next }); };
  const allThemes = [...new Set(songs.flatMap((s) => s.themes))].sort();
  const addTheme = (t: string) => { const v = t.trim().replace(/,$/, ''); if (v && !d.themes.includes(v)) set({ themes: [...d.themes, v] }); setTheme(''); };
  const twin = isNew && d.title.trim() ? songs.find((s) => norm(s.title) === norm(d.title)) : undefined;
  const link = (v?: string) => !v || /^https:\/\/\S+$/.test(v);
  const submit = () => {
    const e: Record<string, string> = {};
    if (!d.title.trim()) e.title = 'Give the song a title.';
    if (d.bpm && !(/^\d+$/.test(d.bpm) && Number(d.bpm) >= 30 && Number(d.bpm) <= 300)) e.bpm = 'A number from 30 to 300.';
    if (d.ccli && !/^\d+$/.test(d.ccli)) e.ccli = 'Digits only.';
    if (!link(d.youtube)) e.youtube = 'Start the link with https://';
    d.sheets.forEach((s, i) => { if (!link(s.url) || !s.url) e['sheet' + i] = 'Start the link with https://'; });
    setErrors(e);
    if (Object.keys(e).length) { requestAnimationFrame(() => document.querySelector<HTMLElement>('.sg-form [aria-invalid="true"]')?.focus()); return; }
    setPhase('saving');
    setTimeout(() => {
      if (state === 'savefail' && tries === 0) { setTries(1); setPhase('failed'); return; }
      if (state === 'conflict' && tries === 0) { setTries(1); setPhase('conflict'); return; }
      const clean = { ...d, title: d.title.trim(), artist: d.artist?.trim() || undefined, bpm: d.bpm || undefined, ccli: d.ccli || undefined, youtube: d.youtube || undefined, key: d.key || undefined, time: d.time || undefined, sections: d.sections.filter((s) => s.content.trim()) };
      onSave(phase === 'conflict' && !mine ? { ...clean, key: 'A' } : clean, isNew);
    }, 800);
  };
  const busy = phase === 'saving';
  return (
    <>
      <PaneBar title={isNew ? 'New song' : 'Edit song'} sub={isNew ? undefined : song.title} onClose={onCancel} backLabel="Cancel" />
      <form className="sg-body sg-form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <TextField label="Title" value={d.title} error={errors.title} autoFocus={isNew} onChange={(e) => set({ title: e.target.value })} />
        {twin ? (
          <Note tone="warn">
            <span><b>Already in the library:</b> {twin.title}{twin.artist ? ' · ' + twin.artist : ''}{twin.key ? ', original key ' + twin.key : ''}.</span>
            <div className="sg-note-acts"><Button className="sg-btn-s" onClick={() => onOpen(twin.id)}>Open it</Button></div>
          </Note>
        ) : null}
        <TextField label="Artist" value={d.artist ?? ''} onChange={(e) => set({ artist: e.target.value })} />
        <div className="sg-two">
          <div className="sg-sel">
            <Select label="Original key" value={d.key ?? ''} onChange={(e) => set({ key: e.target.value })}>
              <option value="">Not set</option>
              <optgroup label="Major">{MAJOR.map((k) => <option key={k}>{k}</option>)}</optgroup>
              <optgroup label="Minor">{MINOR.map((k) => <option key={k}>{k}</option>)}</optgroup>
            </Select>
          </div>
          <TextField label="BPM" inputMode="numeric" value={d.bpm ?? ''} error={errors.bpm} onChange={(e) => set({ bpm: e.target.value.trim() })} />
          <div className="sg-sel">
            <Select label="Time" value={d.time ?? ''} onChange={(e) => set({ time: e.target.value })}>
              <option value="">Not set</option>
              {TIMES.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </div>
          <TextField label="CCLI" inputMode="numeric" value={d.ccli ?? ''} error={errors.ccli} onChange={(e) => set({ ccli: e.target.value.trim() })} />
        </div>
        <p className="v3-small v3-muted sg-hint">The original key is the song’s own. The key for one service is set in that service.</p>

        <div className="v3-field">
          <label className="v3-lab" htmlFor="sg-theme"><span>Themes</span></label>
          <div className="sg-tags">
            {d.themes.map((t) => (
              <span key={t} className={cx('v3-pill sg-tag', 'v3-tone-' + toneOf(t))}>{t}<button type="button" aria-label={'Remove ' + t} onClick={() => set({ themes: d.themes.filter((x) => x !== t) })}><XMarkIcon aria-hidden="true" className="v3-ic-s" /></button></span>
            ))}
            <input id="sg-theme" className="v3-inp" list="sg-theme-list" placeholder={d.themes.length ? 'Add another' : 'Add a theme'} value={theme}
              onChange={(e) => (/,$/.test(e.target.value) || allThemes.includes(e.target.value) ? addTheme(e.target.value) : setTheme(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTheme(theme); } }} onBlur={() => addTheme(theme)} />
            <datalist id="sg-theme-list">{allThemes.filter((t) => !d.themes.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
          </div>
        </div>

        <TextField label="YouTube link" type="url" inputMode="url" placeholder="https://" value={d.youtube ?? ''} error={errors.youtube} onChange={(e) => set({ youtube: e.target.value.trim() })} />

        <fieldset className="sg-set">
          <legend className="v3-lab"><span>Chord sheets</span></legend>
          {d.sheets.map((s, i) => (
            <div key={i} className="sg-sheet">
              <input className="v3-inp" aria-label={'Name of link ' + (i + 1)} placeholder="Name" value={s.label} onChange={(e) => set({ sheets: d.sheets.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} />
              <input className="v3-inp" aria-label={'Address of link ' + (i + 1)} aria-invalid={errors['sheet' + i] ? true : undefined} type="url" inputMode="url" placeholder="https://" value={s.url} onChange={(e) => set({ sheets: d.sheets.map((x, k) => (k === i ? { ...x, url: e.target.value.trim() } : x)) })} />
              <IconButton className="v3-btn-quiet" label={'Remove ' + (s.label || 'link')} icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={() => set({ sheets: d.sheets.filter((_, k) => k !== i) })} />
              {errors['sheet' + i] ? <p className="v3-err sg-sheet-err">{errors['sheet' + i]}</p> : null}
            </div>
          ))}
          <button type="button" className="sg-addrow" onClick={() => set({ sheets: [...d.sheets, { label: d.sheets.length ? '' : 'Chord chart', url: '' }] })}><span>Add a link</span><PlusIcon aria-hidden="true" className="v3-ic" /></button>
        </fieldset>

        <fieldset className="sg-set">
          <legend className="v3-lab"><span>Lyrics</span></legend>
          <datalist id="sg-sec-list">{SECTION_NAMES.map((t) => <option key={t} value={t} />)}</datalist>
          {d.sections.map((s, i) => (
            <div key={i} className="sg-lyr">
              <div className="sg-lyr-h">
                <input className="v3-inp" list="sg-sec-list" aria-label={'Name of section ' + (i + 1)} value={s.title} onChange={(e) => setSection(i, { title: e.target.value })} />
                <Menu label={'More for ' + s.title} viewportAnchored triggerClassName="v3-btn v3-btn-icon v3-btn-quiet" trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />} items={[
                  { id: 'up', label: 'Move up', icon: <ChevronUpIcon aria-hidden="true" className="v3-ic" />, disabled: i === 0, onSelect: () => move(i, -1) },
                  { id: 'down', label: 'Move down', icon: <ChevronDownIcon aria-hidden="true" className="v3-ic" />, disabled: i === d.sections.length - 1, onSelect: () => move(i, 1) },
                  { id: 'remove', label: 'Remove', icon: <TrashIcon aria-hidden="true" className="v3-ic" />, danger: true, separatorBefore: true, onSelect: () => set({ sections: d.sections.filter((_, k) => k !== i) }) },
                ]} />
              </div>
              <textarea className="v3-inp" aria-label={'Words of ' + s.title} placeholder={d.sections.length === 1 ? 'Type, or paste the whole song. It splits at Verse, Chorus and Bridge.' : undefined} rows={Math.max(3, s.content.split('\n').length)} value={s.content}
                onChange={(e) => setSection(i, { content: e.target.value })}
                onPaste={(e) => { const parts = splitLyrics(e.clipboardData.getData('text')); if (parts && !s.content.trim()) { e.preventDefault(); set({ sections: [...d.sections.slice(0, i), ...parts, ...d.sections.slice(i + 1)] }); } }} />
            </div>
          ))}
          <button type="button" className="sg-addrow" onClick={() => { const used = d.sections.map((s) => s.title); set({ sections: [...d.sections, { title: SECTION_NAMES.find((n) => !used.includes(n)) ?? 'Section', content: '' }] }); }}><span>Add a section</span><PlusIcon aria-hidden="true" className="v3-ic" /></button>
        </fieldset>

        {phase === 'failed' ? <div role="alert"><Note tone="bad"><span><b>Not saved.</b> Check your connection and try again. What you typed is kept.</span></Note></div> : null}
        {phase === 'conflict' ? (
          <div role="alert" className="sg-conf">
            <Note tone="warn"><span><b>{PEOPLE.other} changed this song while you were editing.</b> Choose the original key to keep. Your other changes are saved either way.</span></Note>
            <div role="radiogroup" aria-label="Original key" className="sg-conf-o">
              <ConflictChoice who="Yours" value={'Original key ' + (d.key || 'not set')} checked={mine} onChoose={() => setMine(true)} />
              <ConflictChoice who={PEOPLE.other + ', 2 min ago'} value="Original key A" checked={!mine} onChoose={() => setMine(false)} />
            </div>
          </div>
        ) : null}
      </form>
      <div className="sg-save">
        <p className="sg-save-msg" role="status">{offline ? OFFLINE_NOTE : isNew ? 'One library: the song is added for every campus.' : 'One library: this changes the song for every campus.'}</p>
        <Button disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button variant="primary" busy={busy} busyLabel="Saving" disabled={offline || (!dirty && phase === 'idle')} onClick={submit}>{phase === 'failed' ? 'Try again' : 'Save'}</Button>
      </div>
    </>
  );
}

/* ---------- add to a service ---------- */
function AddSheet({ song, services, multi, onClose, onAdd }: { song: Song; services: Service[]; multi: boolean; onClose: () => void; onAdd: (s: Song, v: Service, row: number | 'new', key: string) => void }) {
  const [service, setService] = useState<Service | null>(null);
  const [campus, setCampus] = useState<Campus | null>(null);
  const [row, setRow] = useState<number | 'new' | null>(null);
  const [key, setKey] = useState('');
  const list = services.filter((v) => !campus || v.campus === campus);
  const campuses = [...new Set(services.map((v) => v.campus))];
  const groups = song.key?.endsWith('m') ? [['Minor', MINOR], ['Major', MAJOR]] as const : [['Major', MAJOR], ['Minor', MINOR]] as const;
  const chosen = service?.rows.find((r) => r.id === row);
  return (
    <Dialog open onClose={onClose} title={service ? 'Where in the service' : 'Add to a service'}
      footer={service ? (
        <>
          <Button variant="quiet" onClick={() => { setService(null); setRow(null); }}>Back</Button>
          <Button variant="primary" disabled={row === null} onClick={() => onAdd(song, service, row!, key)}>{chosen?.song ? 'Replace' : 'Add'}</Button>
        </>
      ) : undefined}>
      <p className="sg-add-song"><b>{song.title}</b>{song.key ? <span className="v3-muted"> · original key {song.key}</span> : null}</p>
      {!service ? (
        services.length === 0 ? <p className="v3-muted">No coming services you can edit.</p> : (
          <>
            {multi && campuses.length > 1 ? (
              <div className="sg-camp" role="group" aria-label="Campus">
                {campuses.map((c) => <button key={c} type="button" className="v3-fl-chip" aria-pressed={campus === c} onClick={() => setCampus(campus === c ? null : c)}>{c}</button>)}
              </div>
            ) : null}
            <ul className="sg-pick">
              {list.map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => { setService(v); setRow(v.rows.find((r) => /song/i.test(r.title) && !r.song)?.id ?? null); }}>
                    <DayDate iso={v.date} />
                    <span className="sg-pick-t"><b>{v.campus}</b> {v.time} <span className="v3-muted">· {v.name}</span>{v.rows.some((r) => r.song === song.title) ? <span className="sg-mark">Has it</span> : null}</span>
                    <ChevronRightIcon aria-hidden="true" className="v3-ic-s" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )
      ) : (
        <>
          <p className="v3-small v3-muted sg-add-svc"><DayDate iso={service.date} /> · <b>{service.campus}</b> {service.time} · {service.name}</p>
          <div role="radiogroup" aria-label="Activity" className="sg-slots">
            {service.rows.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={row === r.id} className="sg-slot" onClick={() => setRow(r.id)}>
                <span className="v3-rd" aria-hidden="true" />
                <span className="sg-slot-at">{r.at}</span>
                <span className="sg-slot-t"><b>{r.title}</b>{r.song ? <span className="v3-muted"> · {row === r.id ? 'replaces ' : ''}{r.song}</span> : null}</span>
              </button>
            ))}
            <button type="button" role="radio" aria-checked={row === 'new'} className="sg-slot sg-slot-new" onClick={() => setRow('new')}>
              <span className="v3-rd" aria-hidden="true" />
              <span className="sg-slot-at" />
              <span className="sg-slot-t v3-muted">New activity at the end</span>
              <PlusIcon aria-hidden="true" className="v3-ic" />
            </button>
          </div>
          <div className="v3-skey sg-sel">
            <Select label="Key for this service" value={key} onChange={(e) => setKey(e.target.value)}>
              <option value="">{song.key ? 'Original, ' + song.key : 'Not set'}</option>
              {groups.map(([label, keys]) => <optgroup key={label} label={label}>{keys.map((k) => <option key={k} value={k}>{k}{k === song.key ? ' (original)' : ''}</option>)}</optgroup>)}
            </Select>
          </div>
        </>
      )}
    </Dialog>
  );
}

/* ---------- combine doubles ---------- */
const FIELDS: Array<[keyof Song, string]> = [['title', 'Title'], ['artist', 'Artist'], ['key', 'Original key'], ['bpm', 'BPM'], ['time', 'Time'], ['ccli', 'CCLI'], ['youtube', 'YouTube link']];
function CombineSheet({ songs, stats, onClose, onCombine }: { songs: Song[]; stats: Map<number, Stats>; onClose: () => void; onCombine: (keep: Song, others: Song[], kept: Partial<Song>) => void }) {
  const best = [...songs].sort((a, b) => stats.get(b.id)!.past.length - stats.get(a.id)!.past.length || gapsOf(a).length - gapsOf(b).length)[0];
  const [keepId, setKeepId] = useState(best.id);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const keep = songs.find((s) => s.id === keepId)!;
  const others = songs.filter((s) => s.id !== keepId);
  const uses = others.flatMap((o) => [...stats.get(o.id)!.past, ...stats.get(o.id)!.coming]);
  const coming = others.reduce((n, o) => n + stats.get(o.id)!.coming.length, 0);
  const kept: Partial<Song> = {};
  const rows = FIELDS.map(([field, label]) => {
    const own = keep[field] as string | undefined;
    const values = [...new Set([own, ...others.map((o) => o[field] as string | undefined)].filter(Boolean))] as string[];
    const value = choice[field] ?? own ?? values[0];
    if (value !== own) (kept as Record<string, unknown>)[field] = value;
    return { field, label, values, value, filled: !own && Boolean(value) };
  }).filter((r) => r.values.length > 1 || r.filled);
  const themes = [...new Set(songs.flatMap((s) => s.themes))];
  const sheets = [...new Map(songs.flatMap((s) => s.sheets).map((l) => [l.url, l])).values()];
  const words = (s: Song) => JSON.stringify(s.sections);
  const withLyrics = [keep, ...others].filter((s, i, all) => s.sections.length > 0 && all.findIndex((x) => words(x) === words(s)) === i);
  const lyricsFrom = Number(choice.lyrics ?? withLyrics[0]?.id ?? 0);
  if (themes.length !== keep.themes.length) kept.themes = themes;
  if (sheets.length !== keep.sheets.length) kept.sheets = sheets;
  if (lyricsFrom && lyricsFrom !== keep.id) kept.sections = songs.find((s) => s.id === lyricsFrom)!.sections;
  const differs = rows.length > 0 || themes.length !== keep.themes.length || sheets.length !== keep.sheets.length || withLyrics.length > 1 || (withLyrics.length === 1 && withLyrics[0].id !== keep.id);
  const label = (s: Song) => [s.artist ?? 'No artist', s.key ? 'original ' + s.key : 'no original key', stats.get(s.id)!.past.length ? 'sung ' + stats.get(s.id)!.past.length + '×' : 'not sung'].join(' · ');
  return (
    <Dialog open onClose={onClose} size="wide" title={'Combine ' + songs.length + ' songs'}
      footer={<><Button variant="quiet" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onCombine(keep, others, kept)}>Combine</Button></>}>
      <h3 className="sg-h3 sg-h3-first">Song to keep</h3>
      <div role="radiogroup" aria-label="Song to keep" className="sg-slots">
        {songs.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={keepId === s.id} className="sg-slot" onClick={() => { setKeepId(s.id); setChoice({}); }}>
            <span className="v3-rd" aria-hidden="true" />
            <span className="sg-slot-t"><b>{s.title}</b><span className="sg-slot-m v3-muted">{label(s)}</span></span>
          </button>
        ))}
      </div>
      <h3 className="sg-h3">Details kept</h3>
      <dl className="sg-kept" hidden={!differs}>
        {rows.map((r) => (
          <div key={r.field}>
            <dt className="v3-muted">{r.label}</dt>
            <dd>
              {r.values.length > 1 ? (
                <span className="sg-sel sg-sel-s"><select className="v3-inp" aria-label={r.label + ' to keep'} value={r.value} onChange={(e) => setChoice({ ...choice, [r.field]: e.target.value })}>{r.values.map((v) => <option key={v}>{v}</option>)}</select></span>
              ) : r.value ? <>{r.field === 'youtube' ? 'Kept' : r.value}{r.filled ? <span className="sg-mark">from the other</span> : null}</> : <Dash label="Not set on any" />}
            </dd>
          </div>
        ))}
        {themes.length !== keep.themes.length ? <div><dt className="v3-muted">Themes</dt><dd><span className="sg-themes">{themes.map((t) => <ThemePill key={t} t={t} />)}</span></dd></div> : null}
        {sheets.length !== keep.sheets.length ? <div><dt className="v3-muted">Chord sheets</dt><dd>{sheets.length} {sheets.length === 1 ? 'link' : 'links'}, all kept</dd></div> : null}
        {withLyrics.length > 1 ? (
          <div>
            <dt className="v3-muted">Lyrics</dt>
            <dd><span className="sg-sel sg-sel-s"><select className="v3-inp" aria-label="Lyrics to keep" value={lyricsFrom} onChange={(e) => setChoice({ ...choice, lyrics: e.target.value })}>{withLyrics.map((s) => <option key={s.id} value={s.id}>{(s.artist ?? s.title) + (s.key ? ', ' + s.key : '') + ': ' + s.sections.length + ' sections'}</option>)}</select></span></dd>
          </div>
        ) : withLyrics.length === 1 && withLyrics[0].id !== keep.id ? <div><dt className="v3-muted">Lyrics</dt><dd>{withLyrics[0].sections.length} sections<span className="sg-mark">from the other</span></dd></div> : null}
      </dl>
      <p className="v3-small v3-muted sg-same">{differs ? 'Every other detail is the same, or only the song kept has it.' : 'The songs hold the same details. Nothing is lost.'}</p>
      <h3 className="sg-h3">What happens</h3>
      <ul className="sg-what">
        <li><b>{uses.length} {uses.length === 1 ? 'service moves' : 'services move'}</b> to the song kept{uses.length ? ': ' + [uses.length - coming ? uses.length - coming + ' past' : '', coming ? coming + ' coming' : ''].filter(Boolean).join(', ') : ''}.{uses.length ? ' Each keeps the key it was played in.' : ''}</li>
        <li>{others.length === 1 ? 'The other song leaves' : 'The other ' + others.length + ' songs leave'} the library and the song search.</li>
        <li>Nothing is deleted. Undo puts every song and service back as it was.</li>
      </ul>
    </Dialog>
  );
}
function PickOther({ song, songs, onClose, onPick }: { song: Song; songs: Song[]; onClose: () => void; onPick: (s: Song) => void }) {
  const [q, setQ] = useState('');
  const found = songs.filter((s) => s.id !== song.id && (!q.trim() || (s.title + ' ' + (s.artist ?? '')).toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 8);
  return (
    <Dialog open onClose={onClose} title="Combine with another">
      <p className="sg-add-song"><b>{song.title}</b>{song.artist ? <span className="v3-muted"> · {song.artist}</span> : null}</p>
      <TextField label="The double" placeholder="Find by title or artist" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="sg-pick">
        {found.map((s) => (
          <li key={s.id}><button type="button" onClick={() => onPick(s)}><span className="sg-pick-t"><b>{s.title}</b> <span className="v3-muted">· {[s.artist, s.key ? 'original ' + s.key : null].filter(Boolean).join(' · ') || 'No details yet'}</span></span><ChevronRightIcon aria-hidden="true" className="v3-ic-s" /></button></li>
        ))}
      </ul>
    </Dialog>
  );
}
