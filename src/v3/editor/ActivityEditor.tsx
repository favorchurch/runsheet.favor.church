'use client';

import { MinusIcon, MusicalNoteIcon, PencilSquareIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { songDetailsName, useSongDetails } from '@/v3/actions/songDetails';
import { isRichTextEmpty } from '@/lib/richText';
import { durationInputText } from '@/lib/v3/plan/duration';
import { MAX_DURATION_MINUTES } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type PlanActivity,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import { HistoryContext } from '@/v3/bulk/history/historyContext';
import type { TableHistory } from '@/v3/bulk/history/tableHistory';
import { songPickWrites } from '@/v3/songs/key/model';
import { keyEditWrites, KeyPicker, OtherServiceKeyOffer } from '@/v3/songs/key';
import { SectionEditorContext } from '@/v3/sections/sheet/editorContext';
import { headingTimes } from '@/v3/sections/timeline/heading';
import { detailColumnKey, shownValue } from '@/v3/sync/overlay';
import { FieldStatus } from '@/v3/sync/SyncChip';
import { useMinutesInput, useTitleDraft } from '@/v3/sync/useDrafts';
import { DURATION_INVALID, joinPeople, splitPeople, titleToStored, TITLE_REQUIRED } from '@/v3/sync/values';
import { getPending } from '@/v3/draft/leave/guard';
import { EditorFoot, FieldChanged } from '@/v3/draft/ui/editorParts';
import { EDITOR_WORDS } from '@/v3/draft/ui/words';
import { Button, IconButton } from '@/v3/ui';
import { EditorServiceContext } from '@/v3/workspace/otherEditor/shared';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { EditorDraftContext, type EditorDraft } from './draftContext';
import type { MorphPose } from './morph';
import { rippleText } from './ripple';
import { RichTextEditor } from './RichTextEditor';
import { SearchPopover } from './SearchPopover';
import type { EditorServices } from './types';
import { useEditorMorph } from './useEditorMorph';

export interface ActivityEditorProps {
  /** The activity with the draft's changes on it. */
  activity: PlanActivity;
  plan: Pick<ServicePlan, 'columns' | 'serviceStartMinutes'>;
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
 * team notes. It works on the runsheet's draft (runsheet 542, EditorDraftContext): nothing is sent until Save,
 * each changed field says so, and a concurrent change shows both versions.
 * It opens and closes as the same object as its row (SPEC 14.6, useEditorMorph): onClose runs once the way out has played.
 */
export function ActivityEditor(props: ActivityEditorProps) {
  const draft = useContext(EditorDraftContext);
  // The workspace opens an editor only over a draft.
  return draft ? <DraftedEditor {...props} draft={draft} /> : null;
}

function DraftedEditor({ activity, plan, services, onSongPicked, onClose, pose, draft }: ActivityEditorProps & { draft: EditorDraft }) {
  const { rows, songs } = draft;
  const online = !draft.offline;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const morph = useEditorMorph({ sectionRef, scrimRef, activityId: activity.id, pose });
  const ids = useId();
  const detailKey = detailColumnKey(plan.columns);

  useEffect(() => headingRef.current?.focus(), [activity.id]);
  const history = useContext(HistoryContext);
  const service = useContext(EditorServiceContext);
  useFieldVisits(history, sectionRef, activity.id);

  /** The value on screen: the draft is laid over `activity` already. */
  const valueOf = (key: string): string => shownValue(undefined, activity, key, detailKey);
  const edit = (key: string, value: string) => draft.set(key, value);
  const status = (key: string) => {
    if (draft.notSaved(key)) return <FieldStatus />;
    return draft.changed(key) ? <FieldChanged /> : null;
  };
  const conflict = draft.conflict;

  const close = () => morph.leave(onClose);
  const done = () => draft.ask(close);

  const save = async () => {
    if (draft.saving || !draft.ready) return;
    if (draft.review) return draft.review();
    // A field that would be refused: Save goes to the first, and sends nothing.
    const bad = sectionRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (bad) return bad.focus();
    // Someone else saved a field changed here: Save goes to the pick, and sends nothing until it is made.
    if (draft.blocked) return sectionRef.current?.querySelector<HTMLElement>('.v3-conflict button')?.focus();
    if (draft.dirty && !draft.offline && (await draft.save())) close();
  };
  const cancel = () => {
    // Dropped once the editor has left, so a new activity's row does not vanish under it.
    morph.leave(() => {
      if (draft.dirty) draft.cancel();
      onClose();
    });
  };

  // Ctrl or Cmd+S saves, wherever the focus is while the editor is open.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      // The leave question has its own Save.
      if (!getPending()) void saveRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  const rawDuration = draft.invalid(DURATION_FIELD_KEY);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      done();
    }
  };

  // A section (runsheet 255) shows its title and timing, and only the fields that held something when it opened:
  // one emptied here stays, so it can be typed in again.
  const isSection = Boolean(activity.section);
  const held = useMemo(
    () =>
      new Set([
        ...activity.people.filter((cell) => cell.names.length > 0).map((cell) => cell.key),
        ...activity.teamNotes.filter((note) => !isRichTextEmpty(note.value)).map((note) => note.key),
        ...(detailKey && !isRichTextEmpty(activity.detail) ? [detailKey] : []),
        ...(activity.songItemId !== null ? [SONG_FIELD_KEY] : []),
      ]),
    // Read once for each row, and again if it becomes a section or an activity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activity.id, isSection],
  );
  const holds = (key: string) => !isSection || held.has(key) || draft.changed(key);
  const heading = useContext(SectionEditorContext);
  const people = activity.people.filter((cell) => holds(cell.key));
  const notes = activity.teamNotes.filter((note) => holds(note.key));
  const detailLabel = plan.columns.find((c) => c.key === detailKey)?.name ?? 'Detail';

  return (
    <>
      <div ref={scrimRef} className="v3-ed-scrim" aria-hidden="true" onClick={done} />
      <section ref={sectionRef} className="v3-ed" aria-labelledby={`${ids}-h`} onKeyDown={onKeyDown}>
        <div className="v3-sheet-h v3-ed-h">
          <h2 id={`${ids}-h`} ref={headingRef} tabIndex={-1}>
            {isSection ? (draft.isNew ? 'New section' : 'Edit section') : draft.isNew ? EDITOR_WORDS.newTitle : 'Edit activity'}
            {service ? ` · ${service}` : ''}
          </h2>
          <span className="v3-small v3-muted">
            {draft.offline ? (draft.kept ? EDITOR_WORDS.offlineSub : EDITOR_WORDS.unkeptSub) : draft.isNew ? EDITOR_WORDS.newSub : draft.dirty ? EDITOR_WORDS.changedSub : ''}
          </span>
          <IconButton label="Close editor" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} className="v3-btn-quiet" onClick={done} />
        </div>
        <div className="v3-sheet-b v3-ed-b" inert={draft.saving || !draft.ready ? true : undefined}>
          <TitleField
            key={`title-${activity.id}`}
            id={`${ids}-title`}
            titleText={activity.titleText}
            invalid={draft.invalid(TITLE_FIELD_KEY) !== undefined}
            status={status(TITLE_FIELD_KEY)}
            onChange={(text) => edit(TITLE_FIELD_KEY, titleToStored(text))}
          />
          {conflict(TITLE_FIELD_KEY, 'Title')}

          {isSection ? (
            <div className="v3-field" data-ed-field={SECTION_FIELD_KEY}>
              <SectionTimingField rows={rows} id={activity.id} serviceStart={plan.serviceStartMinutes + heading.clockShift} status={status(SECTION_FIELD_KEY)} onOpen={heading.openTiming} />
              {conflict(SECTION_FIELD_KEY, 'Section time')}
            </div>
          ) : (
            <>
              <DurationField
                key={`dur-${activity.id}`}
                id={`${ids}-dur`}
                minutes={activity.durationMinutes}
                raw={rawDuration}
                status={status(DURATION_FIELD_KEY)}
                ripple={(baseline) => rippleText(rows, plan.serviceStartMinutes, activity.id, baseline, activity.durationMinutes)}
                onChange={(value) => edit(DURATION_FIELD_KEY, value)}
              />
              {conflict(DURATION_FIELD_KEY, 'Duration')}
            </>
          )}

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

          {detailKey && holds(detailKey) ? (
            <div className="v3-field" data-ed-field={detailKey}>
              <div className="v3-lab">
                <span id={`${ids}-detail`}>{detailLabel}</span>
                {status(detailKey)}
              </div>
              <RichTextEditor key={activity.id} label={detailLabel} value={valueOf(detailKey)} onChange={(value) => edit(detailKey, value)} className="v3-ed-detail v3-ed-type" />
              {conflict(detailKey, detailLabel)}
            </div>
          ) : null}

          {holds(SONG_FIELD_KEY) ? (
            <div className="v3-field" data-ed-field={SONG_FIELD_KEY}>
              <SongField
                key={activity.id}
                activity={activity}
                songs={songs}
                songItemId={activity.songItemId}
                songKeysEnabled={Boolean(draft.songKeysEnabled)}
                status={status(SONG_FIELD_KEY)}
                online={online}
                search={services?.searchSongs}
                otherServiceKeyTargets={draft.otherServiceKeyTargets}
                applyKeyToOtherService={draft.applyKeyToOtherService}
                onPick={(song) => {
                  // Named at once in the draft, and by the host after the Save.
                  draft.onSongPicked(song);
                  onSongPicked?.(song);
                  const writes = songPickWrites(activity, song.id, Boolean(draft.songKeysEnabled));
                  if (draft.setMany && writes.length > 1) draft.setMany(writes);
                  else for (const [field, value] of writes) edit(field, value);
                }}
                onKeyChange={(nextKeys) => {
                  const writes = keyEditWrites(activity, nextKeys);
                  draft.onKeySet?.(activity.songItemId, nextKeys);
                  if (draft.setMany && writes.length > 1) draft.setMany(writes);
                  else for (const [field, value] of writes) edit(field, value);
                }}
                onRemove={() => edit(SONG_FIELD_KEY, '')}
              />
              {conflict(SONG_FIELD_KEY, 'Songs')}
            </div>
          ) : null}

          {notes.length > 0 ? (
            <>
              <h3 className="v3-ed-sub">Team notes</h3>
              {notes.map((note) => (
                <div key={note.key} className="v3-field" data-ed-field={note.key}>
                  <div className="v3-lab">
                    <span>{note.label}</span>
                    {status(note.key)}
                  </div>
                  <RichTextEditor key={activity.id} label={note.label} className="v3-ed-type" toolbar="focus" value={valueOf(note.key)} onChange={(value) => edit(note.key, value)} />
                  {conflict(note.key, note.label)}
                </div>
              ))}
            </>
          ) : null}
        </div>
        <EditorFoot
          dirty={draft.review !== null || (draft.dirty && !draft.offline)}
          phase={draft.saving ? 'saving' : draft.failure ? 'failed' : 'idle'}
          note={draft.failure}
          saveLabel={draft.review ? 'Review' : draft.outdated ? 'Save' : undefined}
          onCancel={cancel}
          onSave={() => void save()}
        />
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

/** A heading's set time, which the section sheet changes. */
function SectionTimingField({ rows, id, serviceStart, status, onOpen }: { rows: readonly PlanActivity[]; id: number; serviceStart: number; status: ReactNode; onOpen?: () => void }) {
  const { setTime, off } = headingTimes(rows, rows.findIndex((row) => row.id === id), serviceStart);
  const labelId = useId();
  return (
    <>
      <div className="v3-lab">
        <span id={labelId}>Timing</span>
        {status}
      </div>
      <button type="button" className="v3-btn v3-sec-pick" aria-describedby={labelId} disabled={!onOpen} onClick={onOpen}>
        <span>
          {setTime || 'No set time'}
          {off ? <span className="v3-sec-off"> · {off}</span> : null}
        </span>
      </button>
    </>
  );
}

/** Under the box (runsheet 542, B5). */
export const SECONDS_HINT = 'For seconds, type 4:30.';

function DurationField({
  id,
  minutes,
  raw,
  status,
  ripple,
  onChange,
}: {
  id: string;
  minutes: number;
  /** What the draft holds that is not a duration: it stays in the box until it is fixed. */
  raw?: string;
  status: ReactNode;
  ripple: (baselineMinutes: number) => ReturnType<typeof rippleText>;
  /** The stored value: minutes ("3", or 197/60 for 3:17), or the text as typed while it is not valid (kept, not sent). */
  onChange: (value: string) => void;
}) {
  // The ripple counts from the duration the editor opened with.
  const [baseline] = useState(minutes);
  const box = useMinutesInput(minutes, onChange, raw);
  /** "min" beside whole minutes, as the Table reads; "4:30" says it by itself. */
  const unit = !box.invalid && !box.draft.includes(':');
  const effect = ripple(baseline);
  // The buttons step whole minutes and keep the seconds (3:17 + is 4:17).
  const set = (next: number) => box.type(durationInputText(Math.min(MAX_DURATION_MINUTES, Math.max(0, next))));
  const rippleId = `${id}-ripple`;
  const errorId = `${id}-err`;
  const hintId = `${id}-hint`;
  const describedBy = [box.invalid ? errorId : null, hintId, rippleId].filter(Boolean).join(' ');
  const input = (
    <input
      id={id}
      className="v3-ed-type"
      // A text keyboard: phone number pads have no ":" for "3:17".
      inputMode="text"
      autoComplete="off"
      value={box.draft}
      size={Math.max(1, box.draft.length)}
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
        {/* The number and its unit share the middle cell. The unit is drawn only: the hint below says it in words. */}
        <span className="v3-ed-num">
          {input}
          {unit ? <span aria-hidden="true">min</span> : null}
        </span>
        <button type="button" aria-label="One minute longer" disabled={minutes >= MAX_DURATION_MINUTES} onClick={() => set(minutes + 1)}>
          <PlusIcon aria-hidden="true" className="v3-ic" />
        </button>
      </div>
      {box.invalid ? (
        <p className="v3-err" id={errorId}>
          {DURATION_INVALID}
        </p>
      ) : null}
      <p className="v3-small v3-muted v3-ripple" id={hintId}>
        {SECONDS_HINT}
      </p>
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
  activity,
  songs,
  songItemId,
  songKeysEnabled,
  status,
  online,
  search,
  otherServiceKeyTargets,
  applyKeyToOtherService,
  onPick,
  onKeyChange,
  onRemove,
}: {
  activity: PlanActivity;
  songs: readonly WorkspaceSong[];
  songItemId: number | null;
  songKeysEnabled: boolean;
  status: ReactNode;
  online: boolean;
  search?: EditorServices['searchSongs'];
  otherServiceKeyTargets?: EditorDraft['otherServiceKeyTargets'];
  applyKeyToOtherService?: EditorDraft['applyKeyToOtherService'];
  onPick: (song: WorkspaceSong) => void;
  onKeyChange: (nextKeys: string) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const openSong = useSongDetails();
  const ids = useId();
  const found = useRef(new Map<string, WorkspaceSong>());
  const toggle = () => setOpen((v) => !v);
  const close = () => {
    setOpen(false);
    (editRef.current ?? addRef.current)?.focus();
  };
  /** A song the library no longer names still shows as a card, so it can be removed. */
  const shown: readonly Pick<WorkspaceSong, 'id' | 'title' | 'key'>[] =
    songs.length > 0 ? songs : songItemId !== null ? [{ id: songItemId, title: 'Song from the library' }] : [];
  const line = (song: (typeof shown)[number]) => (
    <>
      <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
      <span className="v3-ed-song-txt">
        <span className="v3-ws-trunc">{song.title}</span>
        {song.key ? <span id={`${ids}-${song.id}`} className="v3-ws-meta">Original key {song.key}</span> : null}
      </span>
    </>
  );
  const activeKey = activity.songKeys ?? '';
  const targets =
    songKeysEnabled && songItemId !== null && activeKey && otherServiceKeyTargets && applyKeyToOtherService
      ? otherServiceKeyTargets(songItemId, activity.id, activeKey)
      : [];
  const offer =
    targets.length > 0 && applyKeyToOtherService ? (
      <OtherServiceKeyOffer
        targets={targets}
        keys={activeKey}
        disabled={!online}
        onApply={applyKeyToOtherService}
      />
    ) : null;

  return (
    <>
      <div className="v3-lab">
        <span>Songs</span>
        {status}
      </div>
      {shown.length > 0 ? (
        <ul className="v3-ws-songs v3-ed-songs v3-ed-songs-act">
          {shown.map((song) => (
            <li key={song.id}>
              {openSong ? (
                <button
                  type="button"
                  className="v3-ws-song v3-ws-song-btn"
                  aria-label={songDetailsName(song.title)}
                  aria-describedby={song.key ? `${ids}-${song.id}` : undefined}
                  onClick={() => openSong({ ...song, activityTitle: activity.titleText, songKeys: activity.songKeys })}
                >
                  {line(song)}
                </button>
              ) : (
                <span className="v3-ws-song">{line(song)}</span>
              )}
              {songKeysEnabled && songItemId !== null ? (
                <KeyPicker
                  songKeys={activity.songKeys}
                  activityTitle={activity.titleText}
                  originalKey={song.key}
                  songTitle={song.title}
                  disabled={!online}
                  onChange={onKeyChange}
                  after={offer}
                />
              ) : null}
              <span className="v3-ed-song-acts">
                {search ? (
                  <IconButton
                    ref={editRef}
                    label={`Change song ${song.title}`}
                    icon={<PencilSquareIcon aria-hidden="true" className="v3-ic" />}
                    className="v3-btn-quiet"
                    aria-expanded={open}
                    disabled={!online}
                    onClick={toggle}
                  />
                ) : null}
                <IconButton label={`Remove ${song.title}`} icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} className="v3-btn-quiet" disabled={!online} onClick={onRemove} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {search ? (
        <div className="v3-menu-wrap">
          {songItemId === null ? (
            <Button
              ref={addRef}
              icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
              aria-expanded={open}
              disabled={!online}
              disabledReason="Songs need a connection."
              onClick={toggle}
            >
              Add song
            </Button>
          ) : null}
          {open ? (
            <SearchPopover
              label="Search the song library"
              placeholder="Song title"
              opener={addRef}
              otherOpener={editRef}
              search={async (query) =>
                (await search(query)).map((s) => {
                  found.current.set(String(s.id), s);
                  return { id: String(s.id), label: s.title, meta: s.key ? `Original key ${s.key}` : undefined };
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
