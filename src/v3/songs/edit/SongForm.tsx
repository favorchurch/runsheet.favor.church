'use client';

import { ChevronDownIcon, ChevronUpIcon, EllipsisHorizontalIcon, ExclamationCircleIcon, PlusIcon, TrashIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode, type RefObject } from 'react';
import { generateSiblingKey } from '@/lib/runsheetSiblingKey';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import { changedDetails, emptySong, SONG_DETAILS, type EditableSong, type SongChanges, type SongDetail } from '@/lib/v3/songs/edit';
import { titleNorm } from '@/lib/v3/songs/library';
import { MAJOR_KEYS, MINOR_KEYS } from '@/lib/v3/songs/serviceKey';
import type { SongFormAnswer, SongPage, SongSaveAnswer, SongTitleAnswer } from '@/lib/v3/songs/types';
import { askToLeave, useLeaveGuard } from '@/v3/draft/leave';
import { endScrollHold, getPending, keepEditing } from '@/v3/draft/leave/guard';
import { LeaveDialog } from '@/v3/draft/ui/LeaveDialog';
import { toneOf } from '@/v3/services/filter/tone';
import { Button, ConflictChoice, cx, IconButton, Menu, MiniLoading, Note, Select, TextField } from '@/v3/ui';
import { SongPaneBar, type PaneBarRefs } from '../SongPaneBar';
import { useAnswer } from '../useAnswer';
import { OFFLINE_NOTE } from '../view';
import {
  checkDraft,
  choiceText,
  draftText,
  fromDraft,
  hasErrors,
  namesOf,
  DETAIL_LABEL,
  newRow,
  NO_ERRORS,
  offeredSection,
  pick,
  SECTION_NAMES,
  splitLyrics,
  TIMES,
  toDraft,
  type Draft,
  type DraftErrors,
  type DraftSection,
  type DraftSheet,
} from './model';

/** What the form reads and writes: the actions of the app, or a fixture's made-up ones. */
export interface SongEditing {
  form: (songId: number) => Promise<SongFormAnswer>;
  save: (songId: number, base: SongChanges, next: SongChanges) => Promise<SongSaveAnswer>;
  add: (guid: string, song: SongChanges) => Promise<SongSaveAnswer>;
  /** Whether a title is in the library already. */
  title: (title: string) => Promise<SongTitleAnswer>;
}

export interface SongFormProps extends PaneBarRefs {
  /** The song to edit, or 'new'. */
  song: number | 'new';
  /** Its title, for the bar. */
  title?: string;
  editing: SongEditing;
  /** The themes the library knows. */
  themes: readonly string[];
  online: boolean;
  /** Focus goes into the form: it was opened by a press, not by its address. */
  takeFocus: boolean;
  /** Written in the same tick as the first change, so that Back right after it asks. */
  dirty: RefObject<boolean>;
  /** Out of the form, once the person may leave. */
  onLeave: () => void;
  onOpenSong: (songId: number) => void;
  /** `leaving`: the person already asked to go elsewhere, and goes there now. */
  onSaved: (song: SongPage, leaving: boolean) => void;
  /** Fixtures: changes typed already, and checked. */
  typed?: SongChanges;
}

/** A new title is looked up this long after the last key. */
const TITLE_WAIT_MS = 300;

/** The place of an open song, as its form (issue 669, A4). */
export function SongForm(props: SongFormProps) {
  const { song, title, editing, onLeave, inWindow, outRef, headingRef, headingId } = props;
  // Said once, as it opens: the song is read after that.
  const [takeFocus] = useState(props.takeFocus);
  const isNew = song === 'new';
  const [attempt, setAttempt] = useState(0);
  const answer = useAnswer(isNew ? null : () => editing.form(song), attempt);
  const start = answer?.ok && !answer.archived ? answer.form : undefined;
  // An archived song has no form: its address gives the song.
  const archived = answer?.ok && answer.archived;
  useEffect(() => {
    if (archived) onLeave();
    // Once, when the answer says so.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archived]);

  // While the song is read there is no field yet: focus waits on the heading.
  useEffect(() => {
    if (takeFocus && !isNew) headingRef?.current?.focus();
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  let body: ReactNode;
  if (isNew) body = <Fields {...props} takeFocus={takeFocus} start={emptySong()} />;
  else if (start) body = <Fields {...props} takeFocus={takeFocus} start={start} />;
  else if (answer === undefined || answer?.ok) body = <MiniLoading label="Loading song" rows={4} />;
  else if (answer?.notFound) body = <Note>This song is not in the library.</Note>;
  else {
    body = (
      <div role="alert" className="v3-svcs-err">
        <Note tone="bad">
          {answer?.error === SIGNED_OUT_MESSAGE ? (
            <span>{answer.error}</span>
          ) : (
            <span>
              <b>Could not load this song.</b> Check your connection and try again.
            </span>
          )}
        </Note>
        <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
      </div>
    );
  }
  return (
    <>
      <SongPaneBar
        title={isNew ? 'New song' : 'Edit song'}
        sub={isNew ? undefined : ((answer?.ok ? answer.form.title : undefined) ?? title)}
        backLabel="Cancel"
        onClose={() => askToLeave(onLeave)}
        inWindow={inWindow}
        outRef={outRef}
        headingRef={headingRef}
        headingId={headingId}
      />
      {isNew || start ? body : <div className="sg-body">{body}</div>}
    </>
  );
}

type Phase = { is: 'idle' | 'saving' } | { is: 'failed'; said?: string };
const IDLE: Phase = { is: 'idle' };

interface Conflict {
  /** What the song holds now, for the details someone else changed. */
  now: SongChanges;
  theirs: Partial<Record<SongDetail, boolean>>;
  /** How long ago the song was last changed. */
  when?: string;
}

/** The themes with those typed, by commas, and not added yet. */
const withTyped = (themes: string[], text: string) => [
  ...themes,
  ...text
    .split(',')
    .map((one) => one.trim())
    .filter((one, i, all) => one && !themes.includes(one) && all.indexOf(one) === i),
];
const TYPED = /^(insertText|insertCompositionText|delete)/;
/** A value a list keeps although it is not one of its own. */
const outside = (value: string, known: readonly string[]) => (value && !known.includes(value) ? <option>{value}</option> : null);
const KEYS: readonly string[] = [...MAJOR_KEYS, ...MINOR_KEYS];

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p className="v3-err sg-row-err" id={id}>
      <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
      <span>{children}</span>
    </p>
  );
}

function Fields({ song, editing, themes: knownThemes, online, takeFocus, dirty, onLeave, onOpenSong, onSaved, typed, start, headingRef }: SongFormProps & { start: EditableSong }) {
  const isNew = song === 'new';
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const outcome = useRef<HTMLDivElement>(null);

  const [base, setBase] = useState(start);
  const [draft, setDraft] = useState<Draft>(() => toDraft({ ...start, ...typed }));
  const [theme, setTheme] = useState('');
  const [errors, setErrors] = useState<DraftErrors>(() => (typed ? checkDraft(draft, start, isNew) : NO_ERRORS));
  const [phase, setPhase] = useState<Phase>(IDLE);
  const [conflict, setConflict] = useState<Conflict | null>(null);

  // What the handlers read: two events may come before one render.
  const held = useRef({ draft, theme, busy: false });
  const [opened] = useState(() => draftText(toDraft(start)));
  /** Made once for the new song, so that adding it again after a lost answer does not add it twice. */
  const [guid] = useState(generateSiblingKey);
  /** The new song as it was first sent, when no answer came: it may be in the library like that. */
  const addedAs = useRef<EditableSong | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const mark = () => {
    dirty.current = Boolean(held.current.theme.trim()) || draftText(held.current.draft) !== opened;
  };
  // Before anything can be pressed. A form that is gone has nothing unsaved.
  useLayoutEffect(() => {
    mark();
    return () => {
      dirty.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (patch: Partial<Draft>) => {
    // What is typed while a save is on its way would be lost with the form.
    if (held.current.busy) return;
    held.current.draft = { ...held.current.draft, ...patch };
    mark();
    setDraft(held.current.draft);
    // What is typed after choosing the other value is the person's own again.
    setConflict((was) => was && { ...was, theirs: { ...was.theirs, ...Object.fromEntries(Object.keys(patch).map((detail) => [detail, false])) } });
    setPhase((was) => (was.is === 'failed' ? IDLE : was));
  };
  const typeTheme = (text: string) => {
    if (held.current.busy) return;
    held.current.theme = text;
    mark();
    setTheme(text);
  };

  /* ---------- focus ---------- */
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (!focusNext.current) return;
    form.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  }, [draft]);
  const firstError = () => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
  const focusFirstError = () => requestAnimationFrame(() => firstError()?.focus());
  /** Once the question has closed, and has put the focus and the page back: what kept the song from being saved. */
  const showOutcome = () =>
    window.setTimeout(() => {
      endScrollHold();
      const wrong = firstError();
      if (wrong) wrong.focus();
      else outcome.current?.scrollIntoView?.({ block: 'nearest' });
    });
  useEffect(() => {
    const at = document.activeElement;
    // Not a field: a phone would open its keyboard over the song.
    if (takeFocus && !isNew && (at === document.body || at === headingRef?.current)) form.current?.focus({ preventScroll: true });
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Under long lyrics the answer would be out of sight.
    if (phase.is === 'failed' || conflict) outcome.current?.scrollIntoView?.({ block: 'nearest' });
  }, [phase, conflict]);

  /** What a save sends, and what it is compared with. */
  const toSend = (typedNow: Draft): { from: EditableSong; sent: Draft } => {
    if (!conflict) return { from: base, sent: typedNow };
    // The values shown are the ones to compare with now. Theirs, where chosen, take the place of what was typed.
    const from = { ...base, ...conflict.now };
    const theirs = pick(conflict.now, SONG_DETAILS.filter((detail) => conflict.theirs[detail] && detail in conflict.now));
    const asRows = toDraft({ ...from, ...theirs });
    const sent = {
      ...typedNow,
      ...theirs,
      sections: theirs.sections ? asRows.sections : typedNow.sections,
      sheets: theirs.sheets ? asRows.sheets : typedNow.sheets,
    };
    return { from, sent };
  };
  /** A save would be sent: there is a connection, and what is typed passes the checks. */
  const canSave = () => {
    const now = held.current;
    const { from, sent } = toSend({ ...now.draft, themes: withTyped(now.draft.themes, now.theme) });
    return online && !hasErrors(checkDraft(sent, from, isNew));
  };

  /* ---------- leaving ---------- */
  const guard = useLeaveGuard({
    get dirty() {
      return dirty.current;
    },
    save: async () => {
      const done = await submit();
      if (!done) showOutcome();
      return done;
    },
    discard: () => {
      dirty.current = false;
    },
    dialog: (question) => (
      <LeaveDialog
        open
        count={1}
        copy={{ title: 'Leave without saving?', body: 'Your changes to this song are not saved yet.' }}
        canSave={canSave()}
        saving={question.saving || held.current.busy}
        onKeep={question.keepEditing}
        onDiscard={question.discard}
        onSave={question.save}
      />
    ),
  });

  /* ---------- themes, chord sheets, sections ---------- */
  const addThemes = (text: string) => {
    if (held.current.busy) return;
    const { themes } = held.current.draft;
    const all = withTyped(themes, text);
    typeTheme('');
    if (all.length > themes.length) update({ themes: all });
  };
  const onTheme = (event: ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    // Picked from the list, not typed: "Joy" may be the start of "Joyful".
    const picked = knownThemes.includes(value) && !TYPED.test((event.nativeEvent as InputEvent).inputType ?? '');
    if (picked || value.includes(',')) addThemes(value);
    else typeTheme(value);
  };
  const removeTheme = (at: number) => {
    const themes = draft.themes.filter((_, i) => i !== at);
    focusNext.current = themes.length ? `.sg-tag:nth-of-type(${Math.min(at, themes.length - 1) + 1}) button` : `[id="${id}-theme"]`;
    update({ themes });
  };

  const setSheet = (at: string, patch: Partial<DraftSheet>) =>
    update({ sheets: held.current.draft.sheets.map((sheet) => (sheet.id === at ? { ...sheet, ...patch } : sheet)) });
  const removeSheet = (at: string) => {
    focusNext.current = '.sg-sheets .sg-addrow';
    update({ sheets: held.current.draft.sheets.filter((sheet) => sheet.id !== at) });
  };
  const setSection = (at: string, patch: Partial<DraftSection>) =>
    update({ sections: held.current.draft.sections.map((section) => (section.id === at ? { ...section, ...patch } : section)) });
  const moreOf = (section: DraftSection | undefined) => (section ? `[data-row="${section.id}"] .v3-btn-icon` : '.sg-sections .sg-addrow');
  const moveSection = (from: number, to: number) => {
    const sections = [...held.current.draft.sections];
    const [moved] = sections.splice(from, 1);
    sections.splice(to, 0, moved);
    focusNext.current = moreOf(moved);
    update({ sections });
  };
  const removeSection = (at: number) => {
    const sections = held.current.draft.sections.filter((_, i) => i !== at);
    focusNext.current = moreOf(sections[Math.min(at, sections.length - 1)]);
    update({ sections });
  };

  const norm = isNew ? titleNorm(draft.title) : '';
  const [found, setFound] = useState<{ norm: string; twin: Extract<SongTitleAnswer, { ok: true }>['twin'] }>();
  useEffect(() => {
    if (!norm || !online) return;
    let live = true;
    const timer = window.setTimeout(() => {
      // Without an answer nothing is pointed out: the form still saves.
      editing.title(held.current.draft.title).then(
        (answer) => live && answer.ok && setFound({ norm, twin: answer.twin }),
        () => undefined,
      );
    }, TITLE_WAIT_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // `norm` says what of the title matters, and the loader's identity is not a reason to ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [norm, online]);
  const twin = found?.norm === norm ? found.twin : undefined;

  /* ---------- saving ---------- */
  const send = async (from: EditableSong, next: EditableSong): Promise<SongSaveAnswer> => {
    if (song !== 'new') {
      const details = changedDetails(from, next);
      return editing.save(song, pick(from, details), pick(next, details));
    }
    const first = addedAs.current;
    addedAs.current ??= next;
    const answer = await editing.add(guid, first ?? next);
    // An earlier try may have added it after all, without what was changed since.
    const since = first && answer.ok ? changedDetails(first, next) : [];
    return first && answer.ok && since.length ? editing.save(answer.song.id, pick(first, since), pick(next, since)) : answer;
  };

  /** True once the song is saved. */
  const submit = async (): Promise<boolean> => {
    if (held.current.busy || !online) return false;
    addThemes(held.current.theme);
    const { from, sent } = toSend(held.current.draft);
    if (conflict && addedAs.current) addedAs.current = { ...addedAs.current, ...conflict.now };
    const found = checkDraft(sent, from, isNew);
    setErrors(found);
    if (hasErrors(found)) {
      focusFirstError();
      return false;
    }

    held.current.busy = true;
    setPhase({ is: 'saving' });
    const answer = await send(from, fromDraft(sent)).catch(() => null);
    held.current.busy = false;
    if (!mounted.current) return Boolean(answer?.ok);
    if (answer?.ok) {
      dirty.current = false;
      setPhase(IDLE);
      onSaved(answer.song, getPending() !== null);
      return true;
    }
    if (answer?.conflict) {
      setBase(from);
      held.current.draft = sent;
      setDraft(sent);
      setConflict({ now: answer.conflict, theirs: {}, when: answer.when });
      setPhase(IDLE);
      // Asked to leave while this save was on its way: the choice comes first, or Save there would write over theirs unseen.
      if (getPending()?.running === null) {
        keepEditing();
        showOutcome();
      }
      return false;
    }
    const { sheets: _sheets, sections: _sections, ...fields } = answer?.fields ?? {};
    if (Object.keys(fields).length) {
      setErrors({ fields, rows: {} });
      setPhase(IDLE);
      focusFirstError();
      return false;
    }
    setPhase({ is: 'failed', said: answer?.error });
    return false;
  };

  const busy = phase.is === 'saving';
  const changed = Boolean(theme.trim()) || draftText(draft) !== opened;
  const mine = conflict ? fromDraft(draft) : base;
  const differing = conflict ? SONG_DETAILS.filter((detail) => detail in conflict.now) : [];
  const text = (detail: 'title' | 'artist' | 'performer') => ({
    label: DETAIL_LABEL[detail],
    value: draft[detail],
    error: errors.fields[detail],
    onChange: (event: ChangeEvent<HTMLInputElement>) => update({ [detail]: event.target.value }),
  });
  const code = (detail: 'bpm' | 'ccli' | 'youtubeUrl') => ({
    label: DETAIL_LABEL[detail],
    value: draft[detail],
    error: errors.fields[detail],
    onChange: (event: ChangeEvent<HTMLInputElement>) => update({ [detail]: event.target.value.trim() }),
  });
  /** What marks a row's control as wrong, and ties the error to it. */
  const wrong = (row: string, at: 'name' | 'value') =>
    errors.rows[row]?.at === at ? { 'aria-invalid': true, 'aria-describedby': `${id}-${row}` } : {};
  const rowError = (row: string) => (errors.rows[row] ? <FieldError id={`${id}-${row}`}>{errors.rows[row].error}</FieldError> : null);

  return (
    <>
      <form
        ref={form}
        tabIndex={-1}
        aria-label={isNew ? 'New song' : 'Edit song'}
        className="sg-body sg-form"
        noValidate
        onSubmit={(event) => event.preventDefault()}
        onFocus={({ target }) => {
          // The browser brings only the caret in sight, not clear of the bars. Long lyrics stay where they were pressed.
          const isField = target.matches('input, select, textarea') && target.offsetHeight < window.innerHeight / 2;
          if (isField) target.scrollIntoView?.({ block: 'nearest' });
        }}
      >
        <TextField {...text('title')} autoFocus={isNew} />
        {twin ? (
          <Note tone="warn">
            <span>
              <b>Already in the library:</b> {twin.title}
              {twin.artist ? ` · ${twin.artist}` : ''}
              {twin.key ? `, original key ${twin.key}` : ''}.
            </span>
            <div className="sg-note-acts">
              <Button className="sg-btn-s" onClick={() => onOpenSong(twin.id)}>
                Open it
              </Button>
            </div>
          </Note>
        ) : null}
        <TextField {...text('artist')} />
        <TextField {...text('performer')} hint="The band or performer" />
        <div className="sg-two">
          <div className="sg-sel">
            <Select label={DETAIL_LABEL.key} value={draft.key} error={errors.fields.key} onChange={(event) => update({ key: event.target.value })}>
              <option value="">Not set</option>
              {outside(start.key, KEYS)}
              {draft.key === start.key ? null : outside(draft.key, KEYS)}
              <optgroup label="Major">
                {MAJOR_KEYS.map((key) => (
                  <option key={key}>{key}</option>
                ))}
              </optgroup>
              <optgroup label="Minor">
                {MINOR_KEYS.map((key) => (
                  <option key={key}>{key}</option>
                ))}
              </optgroup>
            </Select>
          </div>
          <TextField {...code('bpm')} inputMode="numeric" />
          <div className="sg-sel">
            <Select label={DETAIL_LABEL.time} value={draft.time} error={errors.fields.time} onChange={(event) => update({ time: event.target.value })}>
              <option value="">Not set</option>
              {outside(start.time, TIMES)}
              {draft.time === start.time ? null : outside(draft.time, TIMES)}
              {TIMES.map((time) => (
                <option key={time}>{time}</option>
              ))}
            </Select>
          </div>
          <TextField {...code('ccli')} inputMode="numeric" />
        </div>
        <p className="v3-small v3-muted sg-hint">The original key is the song’s own. The key for one service is set in that service.</p>

        <div className="v3-field">
          <label className="v3-lab" htmlFor={`${id}-theme`}>
            <span>{DETAIL_LABEL.themes}</span>
          </label>
          <div className="sg-tags">
            {draft.themes.map((name, i) => (
              <span key={name} className={cx('v3-pill sg-tag', 'v3-tone-' + toneOf(name))}>
                {name}
                <button type="button" aria-label={`Remove ${name}`} onClick={() => removeTheme(i)}>
                  <XMarkIcon aria-hidden="true" className="v3-ic-s" />
                </button>
              </span>
            ))}
            <input
              id={`${id}-theme`}
              className="v3-inp"
              list={`${id}-themes`}
              placeholder={draft.themes.length ? 'Add another' : 'Add a theme'}
              value={theme}
              onChange={onTheme}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                addThemes(held.current.theme);
              }}
              onBlur={() => addThemes(held.current.theme)}
            />
            <datalist id={`${id}-themes`}>
              {knownThemes
                .filter((name) => !draft.themes.includes(name))
                .map((name) => (
                  <option key={name} value={name} />
                ))}
            </datalist>
          </div>
        </div>

        <TextField {...code('youtubeUrl')} type="url" inputMode="url" placeholder="https://" />

        <fieldset className="sg-set sg-sheets">
          <legend className="v3-lab">
            <span>{DETAIL_LABEL.sheets}</span>
          </legend>
          {draft.sheets.map((sheet, i) => (
            <div key={sheet.id} className="sg-sheet">
              <input
                className="v3-inp"
                aria-label={`Name of link ${i + 1}`}
                placeholder="Name"
                value={sheet.label}
                {...wrong(sheet.id, 'name')}
                onChange={(event) => setSheet(sheet.id, { label: event.target.value })}
              />
              <input
                className="v3-inp"
                aria-label={`Address of link ${i + 1}`}
                type="url"
                inputMode="url"
                placeholder="https://"
                value={sheet.url}
                {...wrong(sheet.id, 'value')}
                onChange={(event) => setSheet(sheet.id, { url: event.target.value.trim() })}
              />
              <IconButton
                className="v3-btn-quiet"
                label={`Remove ${sheet.label || 'link'}`}
                icon={<XMarkIcon aria-hidden="true" className="v3-ic" />}
                onClick={() => removeSheet(sheet.id)}
              />
              {rowError(sheet.id)}
            </div>
          ))}
          <button
            type="button"
            className="sg-addrow"
            onClick={() => update({ sheets: [...held.current.draft.sheets, newRow({ label: draft.sheets.length ? '' : 'Chord chart', url: '' })] })}
          >
            <span>Add a link</span>
            <PlusIcon aria-hidden="true" className="v3-ic" />
          </button>
        </fieldset>

        <fieldset className="sg-set sg-sections">
          <legend className="v3-lab">
            <span>{DETAIL_LABEL.sections}</span>
          </legend>
          <datalist id={`${id}-sections`}>
            {SECTION_NAMES.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {draft.sections.map((section, i) => (
            <div key={section.id} className="sg-lyr" data-row={section.id}>
              <div className="sg-lyr-h">
                <input
                  className="v3-inp"
                  list={`${id}-sections`}
                  aria-label={`Name of section ${i + 1}`}
                  value={section.title}
                  {...wrong(section.id, 'name')}
                  onChange={(event) => setSection(section.id, { title: event.target.value })}
                />
                <Menu
                  label={`More for ${section.title || `section ${i + 1}`}`}
                  viewportAnchored
                  triggerClassName="v3-btn v3-btn-icon v3-btn-quiet"
                  trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />}
                  items={[
                    {
                      id: 'up',
                      label: 'Move up',
                      icon: <ChevronUpIcon aria-hidden="true" className="v3-ic" />,
                      disabled: i === 0,
                      onSelect: () => moveSection(i, i - 1),
                    },
                    {
                      id: 'down',
                      label: 'Move down',
                      icon: <ChevronDownIcon aria-hidden="true" className="v3-ic" />,
                      disabled: i === draft.sections.length - 1,
                      onSelect: () => moveSection(i, i + 1),
                    },
                    {
                      id: 'remove',
                      label: 'Remove',
                      icon: <TrashIcon aria-hidden="true" className="v3-ic" />,
                      danger: true,
                      separatorBefore: true,
                      onSelect: () => removeSection(i),
                    },
                  ]}
                />
              </div>
              <textarea
                className="v3-inp"
                aria-label={`Words of ${section.title || `section ${i + 1}`}`}
                placeholder={draft.sections.length === 1 ? 'Type, or paste the whole song. It splits at Verse, Chorus and Bridge.' : undefined}
                rows={Math.max(3, section.content.split('\n').length)}
                value={section.content}
                {...wrong(section.id, 'value')}
                onChange={(event) => setSection(section.id, { content: event.target.value })}
                onPaste={(event) => {
                  if (section.content.trim()) return;
                  const parts = splitLyrics(event.clipboardData.getData('text'), section.title);
                  if (!parts) return;
                  event.preventDefault();
                  const { sections } = held.current.draft;
                  const at = sections.findIndex((one) => one.id === section.id);
                  const [first, ...rest] = parts;
                  // The first part keeps the row, and with it the focus.
                  update({ sections: [...sections.slice(0, at), { ...first, id: section.id }, ...rest.map((part) => newRow(part)), ...sections.slice(at + 1)] });
                }}
              />
              {rowError(section.id)}
            </div>
          ))}
          <button
            type="button"
            className="sg-addrow"
            onClick={() => {
              const { sections } = held.current.draft;
              const title = SECTION_NAMES.find((name) => !sections.some((section) => section.title === name)) ?? 'Section';
              update({ sections: [...sections, offeredSection(title)] });
            }}
          >
            <span>Add a section</span>
            <PlusIcon aria-hidden="true" className="v3-ic" />
          </button>
        </fieldset>

        {phase.is === 'failed' || conflict ? (
          <div ref={outcome} className="sg-outcome">
            {phase.is === 'failed' ? (
              <div role="alert">
                <Note tone="bad">
                  <span>
                    {phase.said ?? (
                      <>
                        <b>Not saved.</b> Check your connection and try again.
                      </>
                    )}{' '}
                    What you typed is kept.
                  </span>
                </Note>
              </div>
            ) : null}
            {conflict ? (
              <div role="alert">
                <Note tone="warn">
                  <span>
                    <b>Someone else changed this song while you were editing.</b> Choose {namesOf(differing)} to keep. Your other changes are saved either way.
                  </span>
                </Note>
                {differing.map((detail) => {
                  const theirs = Boolean(conflict.theirs[detail]);
                  const choose = (chosen: boolean) => {
                    if (!held.current.busy) setConflict({ ...conflict, theirs: { ...conflict.theirs, [detail]: chosen } });
                  };
                  return (
                    <div key={detail} role="radiogroup" aria-label={DETAIL_LABEL[detail]} className="sg-conf-o">
                      <ConflictChoice who="Yours" value={choiceText(detail, mine, conflict.now)} checked={!theirs} onChoose={() => choose(false)} />
                      <ConflictChoice who={conflict.when ? `Someone else, ${conflict.when}` : 'Someone else'} value={choiceText(detail, conflict.now, mine)} checked={theirs} onChoose={() => choose(true)} />
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </form>
      <div className="sg-save">
        <p className="sg-save-msg" role="status">
          {!online ? OFFLINE_NOTE : isNew ? 'One library: the song is added for every campus.' : 'One library: this changes the song for every campus.'}
        </p>
        <Button disabled={busy} onClick={() => guard.ask(onLeave)}>
          Cancel
        </Button>
        <Button
          variant="primary"
          busy={busy}
          busyLabel="Saving"
          disabled={!online || (!changed && !conflict && phase.is === 'idle')}
          onClick={() => void submit()}
        >
          {phase.is === 'failed' ? 'Try again' : 'Save'}
        </Button>
      </div>
      {guard.dialog}
    </>
  );
}
