'use client';

import { MinusIcon, MusicalNoteIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { durationInputText } from '@/lib/v3/plan/duration';
import { MAX_DURATION_MINUTES } from '@/lib/v3/plan/fields';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type PlanActivity,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import { HistoryContext } from '@/v3/bulk/history/historyContext';
import type { TableHistory } from '@/v3/bulk/history/tableHistory';
import { recordCellChange } from '@/v3/sync/fieldCells';
import { fieldKey, fieldMark, type FieldEntry, type FieldSync, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { detailColumnKey, shownValue, storedValue } from '@/v3/sync/overlay';
import { FieldStatus } from '@/v3/sync/SyncChip';
import { useMinutesInput, useTitleDraft } from '@/v3/sync/useDrafts';
import { DURATION_INVALID, joinPeople, splitPeople, titleToStored, TITLE_REQUIRED } from '@/v3/sync/values';
import { getPending } from '@/v3/draft/leave/guard';
import { EditorFoot, FieldChanged } from '@/v3/draft/ui/editorParts';
import { EDITOR_WORDS } from '@/v3/draft/ui/words';
import { Button, IconButton } from '@/v3/ui';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { ConflictNote } from './ConflictNote';
import { EditorDraftContext } from './draftContext';
import type { MorphPose } from './morph';
import { rippleText } from './ripple';
import { RichTextEditor } from './RichTextEditor';
import { SearchPopover } from './SearchPopover';
import type { EditorServices } from './types';
import { useEditorMorph } from './useEditorMorph';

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
  /** Gallery only: draw one frozen frame of the open or close transition instead of playing it. */
  pose?: MorphPose;
}

/**
 * Issue 307: one visit to one field is one step of Undo. The step ends when the focus or a press moves to
 * another field or out of the fields, and when the editor closes or shows another activity.
 */
function useFieldVisits(history: TableHistory | null, sectionRef: RefObject<HTMLElement | null>, activityId: number) {
  useEffect(() => {
    if (!history) return;
    let current: string | null = null;
    const visit = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-ed-field]') : null;
      const field = target && sectionRef.current?.contains(target) ? target.getAttribute('data-ed-field') : null;
      if (field === current) return;
      current = field;
      history.seal();
    };
    document.addEventListener('focusin', visit, true);
    document.addEventListener('pointerdown', visit, true);
    return () => {
      document.removeEventListener('focusin', visit, true);
      document.removeEventListener('pointerdown', visit, true);
      history.seal();
    };
  }, [history, sectionRef, activityId]);
}

/**
 * The activity editor (SPEC "Editing", M21, T02, T04, D06): title, duration stepper with direct
 * entry and the ripple in place, people from Rock, detail with the formatting bar, the song and the
 * team notes. Every change saves as it is typed; there is no Save or Publish button. Each field says
 * when it is saving, kept on this device or not saved, and a concurrent change shows both versions.
 * With a draft (runsheet 542, EditorDraftContext) nothing is sent as it is typed: Cancel and Save replace Done.
 * It opens and closes as the same object as its row (SPEC 14.6, useEditorMorph): onClose runs once the way out has played.
 */
export function ActivityEditor({ activity, rows: hostRows, plan, snapshot, sync, online: hostOnline, songs: hostSongs, services, onSongPicked, onClose, pose }: ActivityEditorProps) {
  const draft = useContext(EditorDraftContext);
  const rows = draft ? draft.rows : hostRows;
  const songs = draft ? draft.songs : hostSongs;
  const online = draft ? !draft.offline : hostOnline;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const morph = useEditorMorph({ sectionRef, scrimRef, activityId: activity.id, pose });
  const ids = useId();
  const detailKey = detailColumnKey(plan.columns);

  useEffect(() => headingRef.current?.focus(), [activity.id]);
  const history = useContext(HistoryContext);
  useFieldVisits(history, sectionRef, activity.id);

  // A draft is laid over `activity` already, and nothing of it is in the save engine.
  const entryOf = (key: string): FieldEntry | undefined => (draft ? undefined : snapshot.entries.get(fieldKey(activity.id, key)));
  /** The stored value now on screen: the local one while it applies, else the plan's. */
  const valueOf = (key: string): string => shownValue(entryOf(key), activity, key, detailKey);
  const edit = (key: string, value: string) => {
    if (draft) return draft.set(key, value);
    if (history) recordCellChange(history, activity, key, value, { snapshot, columns: plan.columns, songs: { [activity.id]: songs } });
    sync.edit(activity.id, key, value, storedValue(activity, key, detailKey));
  };
  const status = (key: string) => {
    if (!draft) return <FieldStatus mark={fieldMark(entryOf(key))} />;
    if (draft.notSaved(key)) return <FieldStatus mark="notSaved" />;
    return draft.changed(key) ? <FieldChanged /> : null;
  };
  const conflict = (key: string, label: string) => {
    if (draft) return draft.conflict(key, label);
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

  const close = () => morph.leave(onClose);
  const done = () => {
    if (draft) return draft.ask(close);
    sync.flush();
    close();
  };

  const save = async () => {
    if (!draft || draft.saving || !draft.ready) return;
    if (draft.review) return draft.review();
    // A field that would be refused: Save goes to the first, and sends nothing.
    const bad = sectionRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (bad) return bad.focus();
    // Someone else saved a field changed here: Save goes to the pick, and sends nothing until it is made.
    if (draft.blocked) return sectionRef.current?.querySelector<HTMLElement>('.v3-conflict button')?.focus();
    if (draft.dirty && !draft.offline && (await draft.save())) close();
  };
  const cancel = () => {
    if (!draft) return;
    // Dropped once the editor has left, so a new activity's row does not vanish under it.
    morph.leave(() => {
      if (draft.dirty) draft.cancel();
      onClose();
    });
  };

  // Ctrl or Cmd+S saves, wherever the focus is while the editor is open.
  const saveRef = useRef(save);
  saveRef.current = save;
  const drafting = draft !== null;
  useEffect(() => {
    if (!drafting) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      // The leave question has its own Save.
      if (!getPending()) void saveRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [drafting]);

  const rawDuration = draft?.invalid(DURATION_FIELD_KEY);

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
      <div ref={scrimRef} className="v3-ed-scrim" aria-hidden="true" onClick={done} />
      <section ref={sectionRef} className="v3-ed" aria-labelledby={`${ids}-h`} onKeyDown={onKeyDown}>
        <div className="v3-sheet-h v3-ed-h">
          <h2 id={`${ids}-h`} ref={headingRef} tabIndex={-1}>
            {draft?.isNew ? EDITOR_WORDS.newTitle : 'Edit activity'}
          </h2>
          <span className="v3-small v3-muted">
            {draft
              ? draft.offline
                ? EDITOR_WORDS.offlineSub
                : draft.isNew
                  ? EDITOR_WORDS.newSub
                  : draft.dirty
                    ? EDITOR_WORDS.changedSub
                    : ''
              : online
                ? 'Changes save as you type.'
                : 'Offline. Saved on this device.'}
          </span>
          <IconButton label="Close editor" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} className="v3-btn-quiet" onClick={done} />
        </div>
        <div className="v3-sheet-b v3-ed-b" inert={draft && (draft.saving || !draft.ready) ? true : undefined}>
          <TitleField
            key={`title-${activity.id}`}
            id={`${ids}-title`}
            titleText={activity.titleText}
            invalid={draft ? draft.invalid(TITLE_FIELD_KEY) !== undefined : entryOf(TITLE_FIELD_KEY)?.state === 'invalid'}
            status={status(TITLE_FIELD_KEY)}
            onChange={(text) => edit(TITLE_FIELD_KEY, titleToStored(text))}
          />
          {conflict(TITLE_FIELD_KEY, 'Title')}

          <DurationField
            key={`dur-${activity.id}`}
            id={`${ids}-dur`}
            minutes={activity.durationMinutes}
            draft={draft ? { raw: rawDuration } : undefined}
            status={status(DURATION_FIELD_KEY)}
            ripple={(baseline) => rippleText(rows, plan.serviceStartMinutes, activity.id, baseline, activity.durationMinutes)}
            onChange={(value) => edit(DURATION_FIELD_KEY, value)}
          />
          {conflict(DURATION_FIELD_KEY, 'Duration')}

          {people.map((cell) => (
            <div key={cell.key} className="v3-field" data-ed-field={cell.key}>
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
            <div className="v3-field" data-ed-field={detailKey}>
              <div className="v3-lab">
                <span id={`${ids}-detail`}>{detailLabel}</span>
                {status(detailKey)}
              </div>
              <RichTextEditor label={detailLabel} value={valueOf(detailKey)} onChange={(value) => edit(detailKey, value)} className="v3-ed-detail v3-ed-type" />
              {conflict(detailKey, detailLabel)}
            </div>
          ) : null}

          <div className="v3-field" data-ed-field={SONG_FIELD_KEY}>
            <SongField
              songs={songs}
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
                <div key={note.key} className="v3-field" data-ed-field={note.key}>
                  <div className="v3-lab">
                    <span>{note.label}</span>
                    {status(note.key)}
                  </div>
                  <RichTextEditor label={note.label} className="v3-ed-type" toolbar="focus" value={valueOf(note.key)} onChange={(value) => edit(note.key, value)} />
                  {conflict(note.key, note.label)}
                </div>
              ))}
            </>
          ) : null}
        </div>
        {draft ? (
          <EditorFoot
            dirty={draft.review !== null || (draft.dirty && !draft.offline)}
            phase={draft.saving ? 'saving' : draft.failure ? 'failed' : 'idle'}
            note={draft.failure}
            saveLabel={draft.review ? 'Review' : undefined}
            onCancel={cancel}
            onSave={() => void save()}
          />
        ) : (
          <div className="v3-sheet-f v3-ed-f">
            <Button variant="primary" onClick={done}>
              Done
            </Button>
          </div>
        )}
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
  const [draft, setDraft] = useTitleDraft(titleText);
  const errorId = `${id}-err`;
  return (
    <div className="v3-field" data-ed-field={TITLE_FIELD_KEY}>
      <div className="v3-lab">
        <label htmlFor={id}>Title</label>
        {status}
      </div>
      <input
        id={id}
        className="v3-inp v3-ed-type"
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

/** Under the box of a draft editor (runsheet 542, B5). */
export const SECONDS_HINT = 'For seconds, type 4:30.';

function DurationField({
  id,
  minutes,
  draft,
  status,
  ripple,
  onChange,
}: {
  id: string;
  minutes: number;
  /** A draft: the box keeps what is typed, shows its unit and says how to give seconds. */
  draft?: { raw?: string };
  status: ReactNode;
  ripple: (baselineMinutes: number) => ReturnType<typeof rippleText>;
  /** The stored value: minutes ("3", or 197/60 for 3:17), or the text as typed while it is not valid (kept, not sent). */
  onChange: (value: string) => void;
}) {
  // The ripple counts from the duration the editor opened with.
  const [baseline] = useState(minutes);
  const box = useMinutesInput(minutes, onChange, draft);
  /** "min" beside whole minutes, as the Table reads; "4:30" says it by itself. */
  const unit = draft !== undefined && !box.invalid && !box.draft.includes(':');
  const effect = ripple(baseline);
  // The buttons step whole minutes and keep the seconds (3:17 + is 4:17).
  const set = (next: number) => box.type(durationInputText(Math.min(MAX_DURATION_MINUTES, Math.max(0, next))));
  const rippleId = `${id}-ripple`;
  const errorId = `${id}-err`;
  const hintId = `${id}-hint`;
  const describedBy = [box.invalid ? errorId : null, draft ? hintId : null, rippleId].filter(Boolean).join(' ');
  const input = (
    <input
      id={id}
      className="v3-ed-type"
      // A text keyboard: phone number pads have no ":" for "3:17".
      inputMode="text"
      autoComplete="off"
      value={box.draft}
      size={draft ? Math.max(1, box.draft.length) : undefined}
      aria-invalid={box.invalid || undefined}
      aria-describedby={describedBy}
      onChange={(event) => box.type(event.target.value)}
      onBlur={box.blur}
    />
  );
  return (
    <div className="v3-field" data-ed-field={DURATION_FIELD_KEY}>
      <div className="v3-lab">
        <label htmlFor={id}>Duration</label>
        {status}
      </div>
      <div className="v3-stepper">
        <button type="button" aria-label="One minute shorter" disabled={minutes <= 0} onClick={() => set(minutes - 1)}>
          <MinusIcon aria-hidden="true" className="v3-ic" />
        </button>
        {draft ? (
          // The number and its unit share the middle cell. The unit is drawn only: the hint below says it in words.
          <span className="v3-ed-num">
            {input}
            {unit ? <span aria-hidden="true">min</span> : null}
          </span>
        ) : (
          input
        )}
        <button type="button" aria-label="One minute longer" disabled={minutes >= MAX_DURATION_MINUTES} onClick={() => set(minutes + 1)}>
          <PlusIcon aria-hidden="true" className="v3-ic" />
        </button>
      </div>
      {box.invalid ? (
        <p className="v3-err" id={errorId}>
          {DURATION_INVALID}
        </p>
      ) : null}
      {draft ? (
        <p className="v3-small v3-muted v3-ripple" id={hintId}>
          {SECONDS_HINT}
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
            opener={addRef}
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
  songs,
  songItemId,
  status,
  online,
  search,
  onPick,
  onRemove,
}: {
  songs: readonly WorkspaceSong[];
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
  /** A song the library no longer names still shows as a card, so it can be removed. */
  const shown: readonly Pick<WorkspaceSong, 'id' | 'title' | 'key'>[] =
    songs.length > 0 ? songs : songItemId !== null ? [{ id: songItemId, title: 'Song from the library' }] : [];
  return (
    <>
      <div className="v3-lab">
        <span>Songs</span>
        {status}
      </div>
      {shown.length > 0 ? (
        <ul className="v3-ws-songs v3-ed-songs">
          {shown.map((song) => (
            <li key={song.id}>
              <span className="v3-ws-song">
                <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
                <span className="v3-ws-trunc">{song.title}</span>
                {song.key ? <span className="v3-ws-meta">Key {song.key}</span> : null}
              </span>
              <IconButton label={`Remove ${song.title}`} icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} className="v3-btn-quiet" disabled={!online} onClick={onRemove} />
            </li>
          ))}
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
              opener={addRef}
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
