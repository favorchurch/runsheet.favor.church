'use client';

import { useState } from 'react';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { Button, Dialog, Note, Spinner } from '@/v3/ui';
import { CheckRow } from './CheckRow';
import { COPY_ROWS_LABEL, COPY_ROWS_LIMIT, copyPreviewHasWrites, type CopyRowsApplyResult, type CopyRowsInput, type CopyRowsPreviewResult } from './copyRows';
import { copyTargets, serviceLabel } from './services';
import type { ServiceActionsApi, ServiceOption } from './types';
import { useLoad } from './useLoad';
import { fieldSongs, fieldWords, useSongTitles } from './useSongTitles';

function toggled<T>(set: ReadonlySet<T>, key: T, on: boolean): Set<T> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

interface Review {
  service: ServiceOption;
  input: CopyRowsInput;
  result: CopyRowsPreviewResult;
}

interface Receipt {
  service: ServiceOption;
  result: CopyRowsApplyResult;
}

const statusLabels = { add: 'Add', update: 'Update', conflict: 'Conflict', same: 'Already matches' };

type PreviewFields = Extract<CopyRowsPreviewResult, { success: true }>['preview']['rows'][number]['addFields'];

/** A new row's values in one line. A heading takes no time, so its 0 minutes are left out. */
function addedSummary(fields: PreviewFields, song: (id: number) => string): string {
  const heading = fields.some((field) => field.key === SECTION_FIELD_KEY);
  return fields
    .filter((field) => !(heading && field.key === DURATION_FIELD_KEY))
    .map((field) => `${field.label}: ${fieldWords(field, song) || 'Blank'}`)
    .join(' · ');
}

export function CopyRowsSheet({
  plan, api, now, thisTime, onClose, onDone,
}: {
  plan: ServicePlan;
  api: Pick<ServiceActionsApi, 'listServices' | 'previewCopyRows' | 'applyCopyRows' | 'loadSong'>;
  now: Date;
  thisTime?: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const loaded = useLoad(async () => {
    const options = await api.listServices();
    if (!options.success) throw new Error(options.error);
    return copyTargets({ channelId: plan.channelId, name: plan.name }, options.services);
  }, plan.channelId);
  const [rowPick, setRowPick] = useState<Set<number>>(new Set());
  const [targetPick, setTargetPick] = useState<Set<number>>(new Set());
  const [includePeople, setIncludePeople] = useState(false);
  const [replaceFields, setReplaceFields] = useState<Set<string>>(new Set());
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [busy, setBusy] = useState(false);

  const previewed = reviews?.flatMap(({ result }) => (result.success ? result.preview.rows : [])) ?? [];
  const song = useSongTitles(api, fieldSongs(previewed.flatMap((row) => [...row.addFields, ...row.updates.flatMap((cell) => [cell.base, cell.field])])));

  const targets = loaded.state.status === 'ready' ? loaded.state.data : [];
  const chosenItems = plan.activities.filter((row) => rowPick.has(row.id)).map((row) => row.id);
  const chosenTargets = targets.filter((service) => targetPick.has(service.channelId));
  const canReview = chosenItems.length > 0 && chosenTargets.length > 0;
  const replacementKeys = (review: Review): Set<string> => new Set(
    review.result.success ? review.result.preview.rows.flatMap((row) => row.updates
      .filter((cell) => replaceFields.has(`${review.input.targetId}/${cell.id}`)).map((cell) => cell.id)) : [],
  );
  const canCopy = Boolean(reviews?.some((review) => review.result.success && copyPreviewHasWrites(review.result.preview.rows, replacementKeys(review))));

  const reviewSelection = async () => {
    if (busy || !canReview) return;
    setBusy(true);
    setReplaceFields(new Set());
    try {
      const next: Review[] = [];
      for (const service of chosenTargets) {
        const input = { sourceId: plan.channelId, targetId: service.channelId, itemIds: chosenItems, includePeople };
        const result = await api.previewCopyRows(input).catch((): CopyRowsPreviewResult => ({ success: false, error: 'Could not preview this service. Nothing was copied.' }));
        next.push({ service, input, result });
      }
      setReviews(next);
    } finally {
      setBusy(false);
    }
  };

  const applySelection = async () => {
    if (busy || !canCopy || !reviews) return;
    setBusy(true);
    try {
      const next: Receipt[] = [];
      for (const review of reviews) {
        if (!review.result.success) {
          next.push({ service: review.service, result: { added: 0, updated: 0, failures: [], error: review.result.error } });
          continue;
        }
        const { fingerprint, rows } = review.result.preview;
        const replace = replacementKeys(review);
        if (!copyPreviewHasWrites(rows, replace)) {
          next.push({ service: review.service, result: { added: 0, updated: 0, failures: [] } });
          continue;
        }
        const result = await api.applyCopyRows({ ...review.input, fingerprint, replaceFields: [...replace] })
          .catch(() => ({ added: 0, updated: 0, failures: [], error: 'Could not confirm what saved. Reload this service before retrying.' }));
        next.push({ service: review.service, result });
      }
      setReceipts(next);
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (receipts) {
    body = <div className="v3-act-results" role="status">
      {receipts.map(({ service, result }) => (
        <Note key={service.channelId} tone={result.error || result.failures.length ? 'warn' : 'ok'}>
          <b>{serviceLabel(service, now)}.</b> {result.added} added, {result.updated} updated.
          {result.error ? ` ${result.error}` : ''}
          {result.failures.length > 0 ? <ul>{result.failures.map((failure, index) => <li key={index}>{failure}</li>)}</ul> : null}
        </Note>
      ))}
    </div>;
  } else if (reviews) {
    body = <>
      <p className="v3-muted">New rows go at the end in source order. Existing rows keep their place. Tick a replacement only if you want to change what’s already there.</p>
      {reviews.map(({ service, input, result }) => (
        <section className="v3-act-gap v3-act-copy-review" key={service.channelId}>
          <h3>{serviceLabel(service, now)}</h3>
          {!result.success ? <Note tone="warn">{result.error}</Note> : (
            <ul className="v3-act-diffs">
              {result.preview.rows.map((row) => <li key={row.sourceId}>
                <p><b>{statusLabels[row.kind]}</b> · #{row.number} {row.title || 'Untitled activity'}</p>
                {row.addFields.length && row.kind === 'add' ? <p className="v3-act-check-hint">{addedSummary(row.addFields, song)}</p> : null}
                {row.notes.map((note, index) => <p className="v3-act-check-hint" key={index}>{note}</p>)}
                {row.updates.map(({ id, field, base, conflict }) => {
                  const key = `${input.targetId}/${id}`;
                  const description = `${fieldWords(base, song) || 'Blank'} → ${fieldWords(field, song) || 'Blank'}`;
                  return conflict ? (
                    <CheckRow key={id} disabled={busy} checked={replaceFields.has(key)} onChange={(checked) => setReplaceFields(toggled(replaceFields, key, checked))} hint={description}>
                      Replace {field.label}
                    </CheckRow>
                  ) : <p key={id} className="v3-act-check-hint">{field.label}: {description}</p>;
                })}
              </li>)}
            </ul>
          )}
        </section>
      ))}
    </>;
  } else if (loaded.state.status === 'loading') {
    body = <p className="v3-act-status" role="status"><Spinner /> Loading services</p>;
  } else if (loaded.state.status === 'error') {
    body = <div role="alert">
      <Note tone="bad">Could not load services.</Note>
      <div className="v3-act-gap"><Button onClick={loaded.retry}>Try again</Button></div>
    </div>;
  } else {
    body = <>
      <p className="v3-muted">Choose rows from {thisTime ? `the ${thisTime}` : 'this'} service. You can copy them even if they haven’t been edited.</p>
      <fieldset className="v3-act-set" disabled={busy}>
        <legend>Rows ({chosenItems.length} selected)</legend>
        {plan.activities.length === 0 ? <p className="v3-muted">There are no activities to copy.</p> : null}
        {plan.activities.map((row, index) => (
          <CheckRow key={row.id} checked={rowPick.has(row.id)} disabled={rowPick.size >= COPY_ROWS_LIMIT && !rowPick.has(row.id)} onChange={(on) => setRowPick(toggled(rowPick, row.id, on))}>
            #{index + 1} {row.titleText || 'Untitled activity'}{row.section ? ' · Section' : ''}
          </CheckRow>
        ))}
        {rowPick.size >= COPY_ROWS_LIMIT ? <p className="v3-muted">Copy up to {COPY_ROWS_LIMIT} rows at a time.</p> : null}
      </fieldset>
      <fieldset className="v3-act-set" disabled={busy}>
        <legend>Copy to</legend>
        {targets.length === 0 ? <p className="v3-muted">There are no eligible services to copy to.</p> : null}
        {targets.map((service) => (
          <CheckRow key={service.channelId} checked={targetPick.has(service.channelId)} onChange={(on) => setTargetPick(toggled(targetPick, service.channelId, on))}>
            {serviceLabel(service, now)}
          </CheckRow>
        ))}
      </fieldset>
      <CheckRow checked={includePeople} disabled={busy} onChange={setIncludePeople} hint="Leave off to keep each service’s people assignments. Roster roles aren’t copied.">
        Include people assignments
      </CheckRow>
    </>;
  }

  return (
    <Dialog open size="wide" onClose={() => { if (!busy) onClose(); }} title={COPY_ROWS_LABEL} footer={
      <div className="v3-act-compare-footer">
        {receipts ? <Button onClick={() => {
          const count = receipts.reduce((sum, { result }) => sum + result.added + result.updated, 0);
          if (count > 0) onDone(`${count} ${count === 1 ? 'row' : 'rows'} copied.`);
          else onClose();
        }}>Done</Button> : <>
          <Button disabled={busy} onClick={() => reviews ? setReviews(null) : onClose()}>{reviews ? 'Back' : 'Cancel'}</Button>
          {reviews ? <Button variant="primary" busy={busy} busyLabel="Copying" disabled={!canCopy} onClick={() => void applySelection()}>Copy rows</Button>
            : <Button variant="primary" busy={busy} busyLabel="Preparing preview" disabled={!canReview} onClick={() => void reviewSelection()}>Preview copy</Button>}
        </>}
      </div>
    }>{body}</Dialog>
  );
}
