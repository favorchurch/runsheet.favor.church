'use client';

import { MinusIcon, MusicalNoteIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { htmlToPlainText } from '@/lib/richText';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type PlanActivity,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import { fieldKey, fieldMark, type FieldEntry, type FieldSync, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { detailColumnKey, isLocalValueCurrent } from '@/v3/sync/overlay';
import { FieldStatus } from '@/v3/sync/SyncChip';
import { joinPeople, parseMinutes, splitPeople, titleToStored, TITLE_REQUIRED } from '@/v3/sync/values';
import { Button, IconButton } from '@/v3/ui';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { ConflictNote } from './ConflictNote';
import { rippleText } from './ripple';
import { RichTextEditor } from './RichTextEditor';
import { SearchPopover } from './SearchPopover';
import type { EditorServices } from './types';

export interface ActivityEditorProps {
  /** The activity as shown, local values included. */
  activity: PlanActivity;
  /** Every activity as shown, for the duration ripple. */
  rows: readonly PlanActivity[];
  plan: Pick<ServicePlan, 'columns' | 'serviceStartMinutes'>;
  snapshot: FieldSyncSnapshot;
  sync: Pick<FieldSync, 'edit' | 'keepMine' | 'useTheirs' | 'flush'>;
  online: boolean;
  songs: readonly WorkspaceSong[];
  services?: EditorServices;
  /** A song chosen in the picker, so the timeline can name it before the plan reloads. */
  onSongPicked?: (song: WorkspaceSong) => void;
  onClose: () => void;
}

const MAX_MINUTES = 1440;

/**
 * The activity editor (SPEC "Editing", M21, T02, T04, D06): title, duration stepper with direct
 * entry and the ripple in place, people from Rock, detail with the formatting bar, the song and the
 * team notes. Every change saves as it is typed; there is no Save or Publish button. Each field says
 * when it is saving, kept on this device or not saved, and a concurrent change shows both versions.
 */
export function ActivityEditor({ activity, rows, plan, snapshot, sync, online, songs, services, onSongPicked, onClose }: ActivityEditorProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const ids = useId();
  const detailKey = detailColumnKey(plan.columns);

  useEffect(() => headingRef.current?.focus(), [activity.id]);

  const entryOf = (key: string): FieldEntry | undefined => snapshot.entries.get(fieldKey(activity.id, key));
  /** The stored value now on screen: the local one while it applies, else the plan's. */
  const valueOf = (key: string): string => {
    const entry = entryOf(key);
    return entry && isLocalValueCurrent(entry, activity) ? entry.value : (activity.fields[key] ?? '');
  };
  const edit = (key: string, value: string) => sync.edit(activity.id, key, value, activity.fields[key] ?? '');
  const status = (key: string) => <FieldStatus mark={fieldMark(entryOf(key))} />;
  const conflict = (key: string, label: string) => {
    const entry = entryOf(key);
    if (entry?.state !== 'conflict' || entry.theirs === undefined) return null;
    return (
      <ConflictNote
        fieldLabel={label}
        theirs={entry.theirs}
        by={entry.by}
        onKeepMine={() => sync.keepMine(entry.key)}
        onUseTheirs={() => sync.useTheirs(entry.key)}
      />
    );
  };

  const done = () => {
    sync.flush();
    onClose();
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      done();
    }
  };

  const people = activity.people;
  const notes = activity.teamNotes;
  const detailLabel = plan.columns.find((c) => c.key === detailKey)?.name ?? 'Detail';

  return (
    <>
      <div className="v3-ed-scrim" aria-hidden="true" onClick={done} />
      <section className="v3-ed" aria-labelledby={`${ids}-h`} onKeyDown={onKeyDown}>
        <div className="v3-sheet-h v3-ed-h">
          <h2 id={`${ids}-h`} ref={headingRef} tabIndex={-1}>
            Edit activity
          </h2>
          <span className="v3-small v3-muted">{online ? 'Changes save as you type.' : 'Offline. Saved on this device.'}</span>
          <IconButton label="Close editor" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} className="v3-btn-quiet" onClick={done} />
        </div>
        <div className="v3-sheet-b v3-ed-b">
          <TitleField
            key={`title-${activity.id}`}
            id={`${ids}-title`}
            titleText={activity.titleText}
            invalid={entryOf(TITLE_FIELD_KEY)?.state === 'invalid'}
            status={status(TITLE_FIELD_KEY)}
            onChange={(text) => edit(TITLE_FIELD_KEY, titleToStored(text))}
          />
          {conflict(TITLE_FIELD_KEY, 'Title')}

          <DurationField
            key={`dur-${activity.id}`}
            id={`${ids}-dur`}
            minutes={activity.durationMinutes}
            status={status(DURATION_FIELD_KEY)}
            ripple={(baseline) => rippleText(rows, plan.serviceStartMinutes, activity.id, baseline, activity.durationMinutes)}
            onChange={(minutes) => edit(DURATION_FIELD_KEY, String(minutes))}
          />
          {conflict(DURATION_FIELD_KEY, 'Duration')}

          {people.map((cell) => (
            <div key={cell.key} className="v3-field">
              <PeopleField
                label={people.length > 1 ? cell.label : 'People'}
                value={valueOf(cell.key)}
                status={status(cell.key)}
                online={online}
                search={services?.searchPeople}
                onChange={(value) => edit(cell.key, value)}
              />
              {conflict(cell.key, cell.label)}
            </div>
          ))}

          {detailKey ? (
            <div className="v3-field">
              <div className="v3-lab">
                <span id={`${ids}-detail`}>{detailLabel}</span>
                {status(detailKey)}
              </div>
              <RichTextEditor label={detailLabel} value={valueOf(detailKey)} onChange={(value) => edit(detailKey, value)} className="v3-ed-detail" />
              {conflict(detailKey, detailLabel)}
            </div>
          ) : null}

          <div className="v3-field">
            <SongField
              song={songs[0]}
              songItemId={activity.songItemId}
              status={status(SONG_FIELD_KEY)}
              online={online}
              search={services?.searchSongs}
              onPick={(song) => {
                onSongPicked?.(song);
                edit(SONG_FIELD_KEY, String(song.id));
              }}
              onRemove={() => edit(SONG_FIELD_KEY, '')}
            />
            {conflict(SONG_FIELD_KEY, 'Songs')}
          </div>

          {notes.length > 0 ? (
            <>
              <h3 className="v3-ed-sub">Team notes</h3>
              {notes.map((note) => (
                <div key={note.key} className="v3-field">
                  <div className="v3-lab">
                    <span>{note.label}</span>
                    {status(note.key)}
                  </div>
                  <RichTextEditor label={note.label} toolbar="focus" value={valueOf(note.key)} onChange={(value) => edit(note.key, value)} />
                  {conflict(note.key, note.label)}
                </div>
              ))}
            </>
          ) : null}
        </div>
        <div className="v3-sheet-f v3-ed-f">
          <Button variant="primary" onClick={done}>
            Done
          </Button>
        </div>
      </section>
    </>
  );
}

function TitleField({
  id,
  titleText,
  invalid,
  status,
  onChange,
}: {
  id: string;
  titleText: string;
  invalid: boolean;
  status: ReactNode;
  onChange: (text: string) => void;
}) {
  const [draft, setDraft] = useState(titleText);
  // A value from outside (Use theirs, a reload) replaces the draft; the draft's own echo does not.
  useEffect(() => {
    setDraft((current) => (htmlToPlainText(titleToStored(current)) === titleText ? current : titleText));
  }, [titleText]);
  const errorId = `${id}-err`;
  return (
    <div className="v3-field">
      <label className="v3-lab" htmlFor={id}>
        <span>Title</span>
        {status}
      </label>
      <input
        id={id}
        className="v3-inp"
        value={draft}
        required
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          onChange(event.target.value);
        }}
      />
      {invalid ? (
        <p className="v3-err" id={errorId}>
          {TITLE_REQUIRED}
        </p>
      ) : null}
    </div>
  );
}

function DurationField({
  id,
  minutes,
  status,
  ripple,
  onChange,
}: {
  id: string;
  minutes: number;
  status: ReactNode;
  ripple: (baselineMinutes: number) => ReturnType<typeof rippleText>;
  onChange: (minutes: number) => void;
}) {
  // The ripple counts from the duration the editor opened with.
  const [baseline] = useState(minutes);
  const [draft, setDraft] = useState(String(minutes));
  useEffect(() => {
    setDraft((current) => (parseMinutes(current) === minutes ? current : String(minutes)));
  }, [minutes]);
  const typed = parseMinutes(draft);
  const effect = ripple(baseline);
  const set = (next: number) => {
    const clamped = Math.min(MAX_MINUTES, Math.max(0, next));
    setDraft(String(clamped));
    if (clamped !== minutes) onChange(clamped);
  };
  const rippleId = `${id}-ripple`;
  const errorId = `${id}-err`;
  return (
    <div className="v3-field">
      <div className="v3-lab">
        <label htmlFor={id}>Duration in minutes</label>
        {status}
      </div>
      <div className="v3-stepper">
        <button type="button" aria-label="One minute shorter" disabled={minutes <= 0} onClick={() => set(minutes - 1)}>
          <MinusIcon aria-hidden="true" className="v3-ic" />
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={draft}
          aria-invalid={typed === null || undefined}
          aria-describedby={typed === null ? `${errorId} ${rippleId}` : rippleId}
          onChange={(event) => {
            setDraft(event.target.value);
            const next = parseMinutes(event.target.value);
            if (next !== null && next !== minutes) onChange(next);
          }}
          onBlur={() => setDraft(String(minutes))}
        />
        <button type="button" aria-label="One minute longer" disabled={minutes >= MAX_MINUTES} onClick={() => set(minutes + 1)}>
          <PlusIcon aria-hidden="true" className="v3-ic" />
        </button>
      </div>
      {typed === null ? (
        <p className="v3-err" id={errorId}>
          Enter whole minutes from 0 to {MAX_MINUTES}.
        </p>
      ) : null}
      {effect ? (
        <p className="v3-small v3-muted v3-ripple" id={rippleId} aria-live="polite">
          {effect.lead}
          {effect.effect ? <b className="v3-ripple-fx"> {effect.effect}</b> : null}
        </p>
      ) : null}
    </div>
  );
}

function PeopleField({
  label,
  value,
  status,
  online,
  search,
  onChange,
}: {
  label: string;
  value: string;
  status: ReactNode;
  online: boolean;
  search?: EditorServices['searchPeople'];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const tokens = splitPeople(value);
  const close = () => {
    setOpen(false);
    addRef.current?.focus();
  };
  return (
    <>
      <div className="v3-lab">
        <span>{label}</span>
        {status}
      </div>
      <div className="v3-chips v3-menu-wrap">
        {tokens.map((token, index) => (
          <span key={`${token.raw}-${index}`} className="v3-chip">
            {token.raw}
            <button type="button" aria-label={`Remove ${token.name}`} onClick={() => onChange(joinPeople(tokens.filter((_, i) => i !== index)))}>
              <XMarkIcon aria-hidden="true" className="v3-ic-s" />
            </button>
          </span>
        ))}
        {search ? (
          <Button
            ref={addRef}
            icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
            aria-expanded={open}
            disabled={!online}
            disabledReason="People search needs a connection."
            onClick={() => setOpen((v) => !v)}
          >
            Add person
          </Button>
        ) : null}
        {open && search ? (
          <SearchPopover
            label="Search people in Rock"
            placeholder="Search by name"
            minChars={2}
            search={async (query) => (await search(query)).map((p) => ({ id: `p:${p.id}`, label: p.name }))}
            extra={(query) => (query.length >= 2 ? { id: `guest:${query}`, label: `Add “${query}” as a guest` } : null)}
            onClose={close}
            onPick={(option) => {
              const raw = option.id.startsWith('guest:') ? `${option.id.slice(6)} (guest)` : option.label;
              if (!tokens.some((t) => t.raw === raw)) onChange(joinPeople([...tokens, { raw }]));
              close();
            }}
          />
        ) : null}
      </div>
    </>
  );
}

function SongField({
  song,
  songItemId,
  status,
  online,
  search,
  onPick,
  onRemove,
}: {
  song?: WorkspaceSong;
  songItemId: number | null;
  status: ReactNode;
  online: boolean;
  search?: EditorServices['searchSongs'];
  onPick: (song: WorkspaceSong) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const found = useRef(new Map<string, WorkspaceSong>());
  const close = () => {
    setOpen(false);
    addRef.current?.focus();
  };
  const title = song?.title ?? (songItemId !== null ? 'Song from the library' : null);
  return (
    <>
      <div className="v3-lab">
        <span>Songs</span>
        {status}
      </div>
      {title ? (
        <ul className="v3-ws-songs v3-ed-songs">
          <li>
            <span className="v3-ws-song">
              <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
              <span className="v3-ws-trunc">{title}</span>
              {song?.key ? <span className="v3-ws-meta">Key {song.key}</span> : null}
            </span>
            <IconButton label={`Remove ${title}`} icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} className="v3-btn-quiet" disabled={!online} onClick={onRemove} />
          </li>
        </ul>
      ) : null}
      {search && songItemId === null ? (
        <div className="v3-menu-wrap">
          <Button
            ref={addRef}
            icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
            aria-expanded={open}
            disabled={!online}
            disabledReason="Songs need a connection."
            onClick={() => setOpen((v) => !v)}
          >
            Add song
          </Button>
          {open ? (
            <SearchPopover
              label="Search the song library"
              placeholder="Song title"
              search={async (query) =>
                (await search(query)).map((s) => {
                  found.current.set(String(s.id), s);
                  return { id: String(s.id), label: s.title, meta: s.key ? `Key ${s.key}` : undefined };
                })
              }
              onClose={close}
              onPick={(option) => {
                const picked = found.current.get(option.id);
                if (picked) onPick(picked);
                close();
              }}
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
