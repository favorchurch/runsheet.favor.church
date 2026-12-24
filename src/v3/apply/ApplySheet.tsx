'use client';

import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { CheckRow } from '@/v3/actions/CheckRow';
import { Button, Dialog, Note, Spinner, Toast } from '@/v3/ui';
import { goes, joinNames, sheetPlan, targetName, type ApplyController, type SheetState } from './controller';
import type { ListedChange } from './list';
import { useApplySnapshot } from './useApply';

const TOAST_MS = 6_000;
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What a change would meet in the ticked services, and why it was left where it was. */
function notes(apply: ApplyController, sheet: SheetState, row: ListedChange): ReactNode[] {
  const ticked = sheet.targets.filter((target) => !sheet.offTargets.has(target.channelId) && !row.done.has(target.channelId));
  const fitted = ticked.map((target) => ({ target, fit: sheet.fits.get(row.key)?.get(target.channelId) }));
  const names = (kind: 'missing' | 'same') => fitted.filter((one) => one.fit?.fit === kind).map((one) => targetName(one.target));
  const out: ReactNode[] = [];
  for (const { target, fit } of fitted) {
    if (fit?.fit === 'replace' && row.kind !== 'delete') {
      out.push(
        <span key={`replace-${target.channelId}`} className="v3-ap-warn">
          {targetName(target)} has “{apply.showRead(row.kind, fit.current)}”. It will be replaced.
        </span>,
      );
    }
    if (fit?.fit === 'refused') out.push(<span key={`refused-${target.channelId}`}>{`${targetName(target)}: ${fit.reason}`}</span>);
  }
  const missing = names('missing');
  const same = names('same');
  if (missing.length) out.push(<span key="missing">{joinNames(missing)} {missing.length === 1 ? 'doesn’t' : 'don’t'} have this activity.</span>);
  if (same.length) out.push(<span key="same">{joinNames(same)} already {same.length === 1 ? 'matches' : 'match'}.</span>);
  for (const [targetId, reason] of sheet.left?.reasons.get(row.key) ?? []) {
    out.push(
      <span key={`left-${targetId}`} className="v3-ap-bad">
        {reason}
      </span>,
    );
  }
  return out;
}

/** One change: what it is, the old value struck through and the new one. */
function ChangeRow({ apply, sheet, row, title }: { apply: ApplyController; sheet: SheetState; row: ListedChange; title: string }) {
  const possible = sheet.targets.some((target) => goes(sheet, row, target.channelId));
  const shown = notes(apply, sheet, row);
  const rename = row.field === TITLE_FIELD_KEY;
  return (
    <CheckRow
      checked={possible && !sheet.offRows.has(row.key)}
      disabled={!possible}
      onChange={(on) => apply.tickRow(row.key, on)}
      hint={
        <>
          {row.kind !== 'delete' && !rename ? (
            <span className="v3-ap-val">
              <del>{apply.show(row.kind, row.before)}</del> <span aria-hidden="true">→</span>
              <span className="v3-vh"> changed to </span> <ins>{apply.show(row.kind, row.after)}</ins>
            </span>
          ) : null}
          {shown}
        </>
      }
    >
      {row.kind === 'delete' ? (
        `Delete ${title}`
      ) : rename ? (
        `Rename ${title} to ${apply.show(row.kind, row.after)}`
      ) : (
        <>
          {title} <span className="v3-ap-f">{apply.fieldName(row.field, row.kind)}</span>
        </>
      )}
    </CheckRow>
  );
}

function Changes({ apply, sheet, added, first }: { apply: ApplyController; sheet: SheetState; added: number; first: Ref<HTMLFieldSetElement> }) {
  const busy = sheet.phase === 'applying';
  /** The name the other services know: a listed rename's old one. */
  const titleOf = (row: ListedChange) => {
    const rename = sheet.rows.find((other) => other.itemId === row.itemId && other.field === TITLE_FIELD_KEY);
    return apply.show('title', rename ? rename.before : row.title);
  };
  return (
    <>
      {sheet.left ? (
        <div className="v3-ap-left" role="alert">
          <Note tone="warn">
            {sheet.left.applied ? 'Everything else was applied.' : 'Nothing was applied.'} {plural(sheet.rows.length, 'change')}{' '}
            {sheet.rows.length === 1 ? 'is' : 'are'} left.
          </Note>
        </div>
      ) : null}
      <fieldset ref={first} className="v3-ap-svcs" disabled={busy}>
        <legend className="v3-vh">Services</legend>
        {sheet.targets.map((target) => {
          const phase = sheet.phases.get(target.channelId);
          return (
            <CheckRow key={target.channelId} checked={!sheet.offTargets.has(target.channelId)} onChange={(on) => apply.tickTarget(target.channelId, on)}>
              {targetName(target)}
              {phase ? (
                <span className="v3-ap-ph" data-phase={phase}>
                  {' '}
                  {phase}
                </span>
              ) : null}
            </CheckRow>
          );
        })}
      </fieldset>
      <fieldset className="v3-act-set v3-ap-set" disabled={busy}>
        <legend className="v3-vh">Changes</legend>
        {sheet.rows.map((row) => (
          <ChangeRow key={row.key} apply={apply} sheet={sheet} row={row} title={titleOf(row)} />
        ))}
      </fieldset>
      {added > 0 && !sheet.left ? (
        <p className="v3-ap-added">
          {added} added {added === 1 ? 'activity' : 'activities'} not listed. Use Copy rows in the More menu.
        </p>
      ) : null}
    </>
  );
}

/**
 * Once a read is back, focus moves to the first service, or to Try again, as the stamped scenes show. It
 * moves from the close button, or from a control the read took away, never from where the person put it.
 */
function useFocusAfterReading(phase: SheetState['phase']) {
  const services = useRef<HTMLFieldSetElement>(null);
  const failed = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const next = phase === 'ready' ? services.current : phase === 'error' ? failed.current : null;
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest('.v3-sheet-h')) return;
    next?.querySelector<HTMLElement>('input, button')?.focus();
  }, [phase]);
  return { services, failed };
}

function Body({ apply, sheet, added }: { apply: ApplyController; sheet: SheetState; added: number }) {
  const first = useFocusAfterReading(sheet.phase);
  if (sheet.phase === 'reading') {
    return (
      <p className="v3-act-status v3-ap-status" role="status">
        <Spinner /> Reading {joinNames(sheet.targets.map(targetName))}
      </p>
    );
  }
  if (sheet.phase === 'error') {
    return (
      <div ref={first.failed} className="v3-ap-status" role="alert">
        <Note tone="bad">Could not read the other services.{sheet.left ? '' : ' Nothing was changed.'}</Note>
        <div className="v3-act-gap">
          <Button onClick={apply.retry}>Try again</Button>
        </div>
      </div>
    );
  }
  return <Changes apply={apply} sheet={sheet} added={added} first={first.services} />;
}

/** The review sheet and the applied toast. */
export function ApplySheet({ apply }: { apply: ApplyController }) {
  const { sheet, toast, added } = useApplySnapshot(apply);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(apply.clearToast, TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast, apply]);

  let button: ReactNode;
  if (sheet && (sheet.phase === 'ready' || sheet.phase === 'applying')) {
    const { rows, reached } = sheetPlan(sheet);
    const ready = reached.length > 0;
    const label = sheet.left ? 'Try again' : ready ? `Apply ${plural(rows.length, 'change')} to ${plural(reached.length, 'service')}` : 'Apply';
    button = (
      <Button variant="primary" busy={sheet.phase === 'applying'} busyLabel="Applying" disabled={!ready && sheet.phase !== 'applying'} onClick={() => void apply.apply()}>
        {label}
      </Button>
    );
  }

  return (
    <>
      <Dialog
        open={sheet !== null}
        onClose={apply.close}
        canClose={sheet?.phase !== 'applying'}
        returnFocusRef={apply.opener}
        title="Apply to other services"
        footer={button}
      >
        {sheet ? <Body apply={apply} sheet={sheet} added={added} /> : null}
      </Dialog>
      {toast ? <Toast>{toast}</Toast> : null}
    </>
  );
}
