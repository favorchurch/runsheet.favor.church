'use client';

/**
 * "Copy rows from another service" (issue 543, part A): choose a service, choose its rows, see where each lands,
 * then copy. Only the last press writes. Times and "too early" come from landCopyFrom, the same as the server's.
 */
import { ChevronRightIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { endTooEarlyError } from '@/lib/v3/sections/change/timing';
import { extractChannelDate } from '@/lib/runsheetDate';
import { Button, Dialog, Note, Spinner } from '@/v3/ui';
import { formatClock, formatDuration } from '@/v3/workspace/model';
import { CheckRow } from './CheckRow';
import type { CopyReceipt } from '@/v3/draft/copyUndo';
import { landCopyFrom, type CopyFromApplyResult, type CopyFromPreview, type CopySourceRow } from './copyFrom';
import { COPY_ROWS_LIMIT, selectedCopyUpdates, type CopyRowsInput } from './copyRows';
import type { PlanFieldValue } from './fieldModel';
import { serviceLabel } from './services';
import type { CopyFromApi, ServiceActionsApi, ServiceOption } from './types';
import { useLoad } from './useLoad';

export const COPY_FROM_LABEL = 'Copy rows from another service';
const EARLIER_SHOWN = 6;
const UNCONFIRMED = 'Could not confirm what was copied. Reload this service before trying again.';

type Preview = { input: CopyRowsInput; preview: CopyFromPreview };

function toggled<T>(set: ReadonlySet<T>, key: T, on: boolean): Set<T> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

/** Same day first, then what is coming up, then the past from the latest. */
function byDay(services: readonly ServiceOption[], hereName: string, now: Date) {
  const day = (name: string) => extractChannelDate(name)?.getTime() ?? 0;
  const here = day(hereName);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const rest = services.filter((service) => day(service.name) !== here);
  return [
    { label: 'Same day', list: services.filter((service) => day(service.name) === here) },
    { label: 'Coming up', list: rest.filter((service) => day(service.name) >= today).sort((a, b) => day(a.name) - day(b.name)) },
    { label: 'Earlier', list: rest.filter((service) => day(service.name) < today).sort((a, b) => day(b.name) - day(a.name)) },
  ].filter((group) => group.list.length > 0);
}

/** A song id stored in a field, or null: none, or the "0" of a music row with no song picked. */
const songId = (raw: string): number | null => (Number(raw) > 0 ? Number(raw) : null);

/** The titles of the songs named, read one by one. A song whose title cannot be read keeps its number. */
function useSongTitles(api: Pick<ServiceActionsApi, 'loadSong'>, ids: readonly (number | null)[]): (id: number) => string {
  const [titles, setTitles] = useState<Record<number, string>>({});
  const asked = useRef(new Set<number>());
  const wanted = ids.filter((id): id is number => id !== null).join(',');
  useEffect(() => {
    for (const id of wanted.split(',').filter(Boolean).map(Number)) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      void api
        .loadSong({ songId: id, title: '' })
        .then((result) => {
          const title = result.success ? (result.song?.cleanTitle || result.song?.title) : undefined;
          if (title) setTitles((was) => ({ ...was, [id]: title }));
        })
        .catch(() => undefined);
    }
  }, [api, wanted]);
  return (id) => titles[id] ?? `Song #${id}`;
}

/** What a copy did, for the message once the sheet is gone. */
function copiedWords({ added, updated }: CopyFromApplyResult): string | undefined {
  const parts = [added ? `${added} added at the end` : '', updated ? `${updated} updated` : ''].filter(Boolean);
  return parts.length > 0 ? `${parts.join(', ')}.` : undefined;
}

/** The count beside Copy rows: every chosen row once, and a part that is zero left out. */
function countWords({ added, updated, kept }: { added: number; updated: number; kept: number }): string {
  return [added ? `${added} new` : '', updated ? `${updated} updated` : '', kept ? `${kept} kept as ${kept === 1 ? 'it is' : 'they are'}` : ''].filter(Boolean).join(', ');
}

export function CopyFromSheet({
  plan,
  api,
  now,
  live = false,
  offline = false,
  onCopied,
  onClose,
}: {
  plan: ServicePlan;
  api: CopyFromApi & Pick<ServiceActionsApi, 'loadSong'>;
  now: Date;
  /** The service is running: the sheet says that everyone sees the rows at once. */
  live?: boolean;
  offline?: boolean;
  /** The server has answered the last press: what it wrote, which may be nothing that is known. */
  onCopied: (receipt: CopyReceipt) => void;
  /** `message`: what the whole copy did, to say once the sheet is gone. */
  onClose: (message?: string) => void;
}) {
  const [source, setSource] = useState<ServiceOption | null>(null);
  const [step, setStep] = useState<'service' | 'rows' | 'review' | 'result'>('service');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [includePeople, setIncludePeople] = useState(false);
  const [replace, setReplace] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<CopyFromApplyResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<'preview' | 'copy' | null>(null);
  const working = useRef(false);
  const [more, setMore] = useState(false);
  const firstButton = useRef<HTMLButtonElement>(null);
  const shownStep = useRef(step);

  // The button that was pressed goes with its step: the next one starts at its top, on its first button.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    const scroller = firstButton.current?.closest('.v3-sheet')?.querySelector('.v3-sheet-b');
    if (scroller) scroller.scrollTop = 0;
    firstButton.current?.focus();
  }, [step]);

  const services = useLoad(async () => {
    const answer = await api.listCopySources(plan.channelId);
    if (!answer.success) throw new Error(answer.error);
    return answer.services;
  }, plan.channelId);
  const sourceId = source?.channelId ?? null;
  const loaded = useLoad(async () => {
    if (sourceId === null) return null;
    const answer = await api.loadCopySource({ sourceId, targetId: plan.channelId });
    if (!answer.success) throw new Error(answer.error);
    return { sourceId, rows: answer.rows };
  }, sourceId);
  // For one render after another service is chosen the answer is still the last one's.
  const rows: CopySourceRow[] | null = loaded.state.status === 'ready' && loaded.state.data?.sourceId === sourceId ? loaded.state.data.rows : null;
  // Rows read again may have lost a ticked one.
  useEffect(() => {
    if (!rows) return;
    setPicked((was) => {
      const still = rows.filter((row) => was.has(row.id));
      return still.length === was.size ? was : new Set(still.map((row) => row.id));
    });
  }, [rows]);

  const shownFields = preview?.preview.rows.flatMap((row) => [...row.addFields, ...row.updates.flatMap((cell) => [cell.base, cell.field])]) ?? [];
  const song = useSongTitles(api, [
    ...(rows?.map((row) => row.songItemId) ?? []),
    ...shownFields.map((field) => (field.kind === 'song' ? songId(field.raw) : null)),
  ]);
  const words = (field: PlanFieldValue) => {
    const id = field.kind === 'song' ? songId(field.raw) : null;
    return id === null ? field.text : song(id);
  };

  const review = useMemo(() => {
    if (!preview) return null;
    const { here, rows: planned } = preview.preview;
    const landed = landCopyFrom(here, planned, replace);
    const held = new Set(here.rows.map((row) => row.id));
    const items = planned.map((row) => {
      const tooEarly = landed.tooEarly.has(row.sourceId);
      const added = row.targetId === undefined && (row.kind === 'add' || Boolean(row.heldForEnd)) && !tooEarly;
      // Rock refuses a set time that is too early, and the whole row is then put back.
      const updated = !added && row.targetId !== undefined && held.has(row.targetId) && !tooEarly && selectedCopyUpdates(row, replace).length > 0;
      return { row, added, updated, tooEarly, place: landed.places.get(row.sourceId) };
    });
    const added = items.filter((item) => item.added).length;
    const updated = items.filter((item) => item.updated).length;
    return { items, added, updated, kept: items.length - added - updated };
  }, [preview, replace]);

  const choose = (service: ServiceOption) => {
    if (service.channelId !== sourceId) {
      setPicked(new Set());
      setSource(service);
    }
    setProblem(null);
    setStep('rows');
  };

  /** Back to the rows after a refusal, read again: what changed may be among them. */
  const rowsAgain = (why: string) => {
    setProblem(why);
    setPreview(null);
    setStep('rows');
    loaded.retry();
  };

  const readPreview = async () => {
    if (working.current || !rows || sourceId === null) return;
    const itemIds = rows.filter((row) => picked.has(row.id)).map((row) => row.id);
    if (itemIds.length === 0) return;
    working.current = true;
    setBusy('preview');
    setProblem(null);
    const input = { sourceId, targetId: plan.channelId, itemIds, includePeople };
    const answer = await api.previewCopyFrom(input).catch(() => ({ success: false as const, error: 'Could not preview this copy. Nothing was copied.' }));
    working.current = false;
    setBusy(null);
    if (!answer.success) {
      rowsAgain(answer.error);
      return;
    }
    setReplace(new Set());
    setPreview({ input, preview: answer.preview });
    setStep('review');
  };

  const copy = async () => {
    if (working.current || !preview || !review || review.added + review.updated === 0) return;
    working.current = true;
    setBusy('copy');
    setProblem(null);
    let answer: CopyFromApplyResult | null = null;
    try {
      answer = await api.applyCopyFrom({ ...preview.input, fingerprint: preview.preview.fingerprint, replaceFields: [...replace] });
    } catch {
      // No answer: what was written is not known.
    }
    working.current = false;
    setBusy(null);
    onCopied({ addedItemIds: answer?.addedItemIds ?? [], updatedRows: answer?.updatedRows ?? [], planned: preview.preview.rows });
    const wrote = answer ? answer.addedItemIds.length + answer.updatedRows.length : 0;
    if (!answer || (answer.error && wrote === 0 && answer.failures.length === 0)) {
      // Refused before anything was written (as when either runsheet changed), or unconfirmed: preview again.
      rowsAgain(answer?.error ?? UNCONFIRMED);
    } else if (answer.error || answer.failures.length > 0) {
      setResult(answer);
      setStep('result');
    } else onClose(copiedWords(answer));
  };
  /** After a copy that stopped part way, closing still says what went in. */
  const close = () => onClose(result ? copiedWords(result) : undefined);

  let body;
  if (step === 'result' && result) {
    const inPlace = result.addedItemIds.length + result.updatedRows.length;
    body = (
      <div role="status">
        <Note tone="warn">
          <b>Not everything was copied.</b> {inPlace === 0 ? 'No rows are in.' : inPlace === 1 ? '1 row is in.' : `${inPlace} rows are in.`}
          {result.error ? ` ${result.error}` : ''}
          {result.failures.length > 0 ? (
            <ul>
              {result.failures.map((failure, index) => (
                <li key={index}>{failure}</li>
              ))}
            </ul>
          ) : null}
        </Note>
      </div>
    );
  } else if (step === 'service') {
    const groups = services.state.status === 'ready' ? byDay(services.state.data, plan.name, now) : [];
    body =
      services.state.status === 'loading' ? (
        <p className="v3-act-status" role="status">
          <Spinner /> Loading services
        </p>
      ) : services.state.status === 'error' ? (
        <div role="alert">
          <Note tone="bad">Could not load services.</Note>
          <div className="v3-act-gap">
            <Button onClick={services.retry}>Try again</Button>
          </div>
        </div>
      ) : groups.length === 0 ? (
        <p className="v3-muted">There is no other service to copy from.</p>
      ) : (
        groups.map((group) => {
          const cut = group.label === 'Earlier' && !more && group.list.length > EARLIER_SHOWN;
          return (
            <section key={group.label} className="v3-act-cf-g">
              <h3>{group.label}</h3>
              <ul>
                {(cut ? group.list.slice(0, EARLIER_SHOWN) : group.list).map((service) => (
                  <li key={service.channelId}>
                    <button type="button" onClick={() => choose(service)}>
                      <span>{serviceLabel(service, now)}</span>
                      <ChevronRightIcon aria-hidden="true" className="v3-ic-s" />
                    </button>
                  </li>
                ))}
              </ul>
              {cut ? (
                <Button variant="quiet" onClick={() => setMore(true)}>
                  Show {group.list.length - EARLIER_SHOWN} more
                </Button>
              ) : null}
            </section>
          );
        })
      );
  } else {
    const from = (
      <p className="v3-act-cf-from">
        <span className="v3-muted">From</span> <b>{source ? serviceLabel(source, now) : ''}</b>
      </p>
    );
    if (step === 'review' && review) {
      body = (
        <>
          {from}
          {live ? (
            <div className="v3-act-gap-b">
              <Note tone="warn">This service is live. Everyone sees the copied rows at once.</Note>
            </div>
          ) : null}
          {problem ? (
            <div className="v3-act-gap-b" role="alert">
              <Note tone="bad">{problem}</Note>
            </div>
          ) : null}
          <p className="v3-muted">New rows go at the end, in their order. Rows with the same title keep their place. Tick a replacement only if you want to change what’s already here.</p>
          <ul className="v3-act-diffs">
            {review.items.map(({ row, added, tooEarly, place }) => {
              const heading = row.addFields.some((field) => field.key === SECTION_FIELD_KEY);
              const heldNote = row.heldForEnd;
              // A held heading that the ticked replacements make room for is no longer held.
              const notes = added && heldNote ? row.notes.filter((note) => note !== heldNote) : row.notes;
              const refused = tooEarly && row.targetId !== undefined ? endTooEarlyError(row.title) : null;
              const status = added ? 'Add' : row.kind === 'update' ? 'Update' : row.kind === 'same' ? 'Already matches' : row.updates.length ? 'Differs' : 'Not copied';
              return (
                <li key={row.sourceId}>
                  <div className="v3-act-cf-h">
                    <b>{row.title || 'Untitled activity'}</b>
                    <span>{status}</span>
                  </div>
                  {place && (added || row.targetId !== undefined) ? (
                    <p className="v3-act-check-hint">
                      Row {place.number}, {added ? 'starts ' : ''}
                      {formatClock(place.startMinutes)}
                    </p>
                  ) : null}
                  {added ? (
                    <p className="v3-act-check-hint">
                      {row.addFields
                        .filter((field) => field.key !== TITLE_FIELD_KEY && !(heading && field.key === DURATION_FIELD_KEY))
                        .map((field) => `${field.label}: ${words(field) || 'Blank'}`)
                        .join(' · ')}
                    </p>
                  ) : null}
                  {[...notes, ...(refused ? [refused] : [])].map((note, index) => (
                    <p className="v3-act-check-hint" key={index}>
                      {note}
                    </p>
                  ))}
                  {row.updates.map(({ id, field, base, conflict }) => {
                    const change = `${words(base) || 'Blank'} → ${words(field) || 'Blank'}`;
                    return conflict ? (
                      <CheckRow key={id} disabled={busy !== null} checked={replace.has(id)} onChange={(on) => setReplace(toggled(replace, id, on))} hint={change}>
                        Replace {field.label}
                      </CheckRow>
                    ) : (
                      <p key={id} className="v3-act-check-hint">
                        {field.label}: {change}
                      </p>
                    );
                  })}
                </li>
              );
            })}
          </ul>
        </>
      );
    } else {
      body = (
        <>
          {from}
          {problem ? (
            <div className="v3-act-gap-b" role="alert">
              <Note tone="bad">{problem}</Note>
            </div>
          ) : null}
          {loaded.state.status === 'error' ? (
            <div role="alert">
              <Note tone="bad">Could not load this service.</Note>
              <div className="v3-act-gap">
                <Button onClick={loaded.retry}>Try again</Button>
              </div>
            </div>
          ) : !rows ? (
            <p className="v3-act-status" role="status">
              <Spinner /> Loading rows
            </p>
          ) : rows.length === 0 ? (
            <p className="v3-muted">This service has no activities yet.</p>
          ) : (
            <>
              <fieldset className="v3-act-set" disabled={busy !== null}>
                <legend>Rows ({picked.size} selected)</legend>
                {rows.length <= COPY_ROWS_LIMIT ? (
                  <CheckRow checked={picked.size === rows.length} onChange={(on) => setPicked(new Set(on ? rows.map((row) => row.id) : []))}>
                    All {rows.length} rows
                  </CheckRow>
                ) : null}
                {rows.map((row) => (
                  <CheckRow
                    key={row.id}
                    checked={picked.has(row.id)}
                    disabled={picked.size >= COPY_ROWS_LIMIT && !picked.has(row.id)}
                    onChange={(on) => setPicked(toggled(picked, row.id, on))}
                    hint={row.section ? 'Section' : [formatDuration(row.durationMinutes), row.songItemId ? song(row.songItemId) : ''].filter(Boolean).join(' · ')}
                  >
                    #{row.number} {row.title || 'Untitled activity'}
                  </CheckRow>
                ))}
                {picked.size >= COPY_ROWS_LIMIT ? <p className="v3-muted">Copy up to {COPY_ROWS_LIMIT} rows at a time.</p> : null}
              </fieldset>
              <div className="v3-act-cf-people">
                <CheckRow checked={includePeople} disabled={busy !== null} onChange={setIncludePeople} hint="Leave off to keep the people already in this service.">
                  Include people assignments
                </CheckRow>
              </div>
              <p className="v3-act-small v3-muted">Length, song, detail and team notes come along. Start times follow from where a row lands. Key roles, roster and preacher notes are not copied.</p>
            </>
          )}
        </>
      );
    }
  }

  const back = () => {
    setProblem(null);
    if (step === 'service') close();
    else setStep(step === 'review' ? 'rows' : 'service');
  };
  return (
    <Dialog
      open
      size="wide"
      canClose={busy !== 'copy'}
      onClose={close}
      title={COPY_FROM_LABEL}
      footer={
        <div className="v3-act-compare-footer">
          {step === 'result' ? (
            <Button ref={firstButton} onClick={close}>
              Close
            </Button>
          ) : (
            <>
              <Button ref={firstButton} disabled={busy !== null} onClick={back}>
                {step === 'service' ? 'Cancel' : 'Back'}
              </Button>
              {offline && step !== 'service' ? <span className="v3-act-cf-sum">Needs a connection</span> : step === 'review' ? <span className="v3-act-cf-sum" role="status">{review ? countWords(review) : ''}</span> : null}
              {step === 'rows' ? (
                <Button variant="primary" busy={busy === 'preview'} busyLabel="Preparing preview" disabled={offline || !rows || picked.size === 0} onClick={() => void readPreview()}>
                  Preview copy
                </Button>
              ) : null}
              {step === 'review' ? (
                <Button variant="primary" busy={busy === 'copy'} busyLabel="Copying" disabled={offline || !review || review.added + review.updated === 0} onClick={() => void copy()}>
                  Copy rows
                </Button>
              ) : null}
            </>
          )}
        </div>
      }
    >
      {body}
    </Dialog>
  );
}
