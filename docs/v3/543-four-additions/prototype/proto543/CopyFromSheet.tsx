'use client';

import { ChevronRightIcon } from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { extractChannelDate } from '@/lib/runsheetDate';
import { CheckRow } from '@/v3/actions/CheckRow';
import { COPY_ROWS_LIMIT, copyPreviewHasWrites, planCopyRows, selectedCopyUpdates } from '@/v3/actions/copyRows';
import { serviceLabel } from '@/v3/actions/services';
import type { ServiceOption } from '@/v3/actions/types';
import { Button, Dialog, Note, Spinner } from '@/v3/ui';
import { formatClock, formatDuration } from '@/v3/workspace/model';
import './proto543.css';

/** Issue 543 A, design mock: the other way round of "Copy rows to another service", with its preview and rules. */
export const COPY_FROM_LABEL = 'Copy rows from another service';

export interface CopyFromApi {
  sources: () => Promise<ServiceOption[]>;
  load: (channelId: number) => Promise<ServicePlan>;
  songs: Readonly<Record<string, string>>;
  copy: (rows: number) => Promise<{ failed?: string }>;
}
export interface CopyFromStart { source?: number; rows?: number[] | 'all'; people?: boolean; step?: 'review' | 'done' | 'busy' | 'part'; stuck?: 'loading' | 'error' | 'rows-loading' | 'rows-error' }

const toggled = <T,>(set: ReadonlySet<T>, key: T, on: boolean) => { const next = new Set(set); if (on) next.add(key); else next.delete(key); return next; };
const EARLIER_SHOWN = 6;

function byDay(services: ServiceOption[], here: ServicePlan, now: Date) {
  const day = (name: string) => extractChannelDate(name)?.getTime() ?? 0;
  const mine = day(here.name);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const others = services.filter((s) => s.channelId !== here.channelId);
  return [
    { label: 'Same day', list: others.filter((s) => day(s.name) === mine) },
    { label: 'Coming up', list: others.filter((s) => day(s.name) !== mine && day(s.name) >= today).sort((a, b) => day(a.name) - day(b.name)) },
    { label: 'Earlier', list: others.filter((s) => day(s.name) !== mine && day(s.name) < today).sort((a, b) => day(b.name) - day(a.name)) },
  ].filter((group) => group.list.length > 0);
}

export function CopyFromSheet({ plan, api, now, live = false, start = {}, onClose, onDone }: {
  plan: ServicePlan;
  api: CopyFromApi;
  now: Date;
  live?: boolean;
  start?: CopyFromStart;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [services, setServices] = useState<ServiceOption[] | 'loading' | 'error'>('loading');
  const [source, setSource] = useState<ServiceOption | null>(null);
  const [from, setFrom] = useState<ServicePlan | 'loading' | 'error'>('loading');
  const [pick, setPick] = useState<ReadonlySet<number>>(new Set());
  const [people, setPeople] = useState(Boolean(start.people));
  const [replace, setReplace] = useState<ReadonlySet<string>>(new Set());
  const [step, setStep] = useState<'service' | 'rows' | 'review' | 'done'>('service');
  const [busy, setBusy] = useState(start.step === 'busy');
  const [failed, setFailed] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const choose = async (service: ServiceOption, rows?: number[] | 'all') => {
    setSource(service);
    setFrom('loading');
    setStep('rows');
    if (start.stuck === 'rows-loading') return;
    try {
      if (start.stuck === 'rows-error') throw new Error('fixture');
      const loaded = await api.load(service.channelId);
      setFrom(loaded);
      setPick(new Set(rows === 'all' ? loaded.activities.map((a) => a.id) : rows ?? []));
      if (start.step) setStep(start.step === 'part' ? 'done' : start.step === 'busy' ? 'review' : start.step);
      if (start.step === 'part') setFailed('Sermon: Rock stopped answering. This row was put back to how it was.');
    } catch { setFrom('error'); }
  };
  const [begun] = useState(() => { queueMicrotask(async () => {
    if (start.stuck === 'loading') return;
    if (start.stuck === 'error') { setServices('error'); return; }
    const list = await api.sources();
    setServices(list);
    const first = list.find((s) => s.channelId === start.source);
    if (first) void choose(first, start.rows);
  }); return true; });
  void begun;

  const rows = from === 'loading' || from === 'error' ? [] : from.activities;
  const preview = useMemo(() => (from === 'loading' || from === 'error' ? [] : planCopyRows(from, plan, [...pick], people, true)), [from, plan, pick, people]);
  const song = (text: string) => text.replace(/Song #(\d+)/, (all, id) => api.songs[id] ?? all);
  // Where each row ends up here: a matched row keeps its place, a new one follows the last activity.
  const landing = new Map<number, string>();
  let clock = plan.activities.length ? plan.activities[plan.activities.length - 1].plannedEndMinutes : plan.serviceStartMinutes;
  let place = plan.activities.length;
  const row = (id: number) => rows.find((a) => a.id === id) as PlanActivity;
  for (const item of preview) {
    if (item.kind === 'add') {
      place += 1;
      landing.set(item.sourceId, 'Row ' + place + ', starts ' + formatClock(clock));
      clock += row(item.sourceId).durationMinutes;
    } else {
      const at = plan.activities.findIndex((a) => a.id === item.targetId);
      if (at >= 0) landing.set(item.sourceId, 'Row ' + (at + 1) + ', ' + formatClock(plan.activities[at].plannedStartMinutes));
    }
  }
  const added = preview.filter((r) => r.kind === 'add').length;
  const updated = preview.filter((r) => r.kind !== 'add' && selectedCopyUpdates(r, replace).length > 0).length;
  const same = preview.filter((r) => r.kind === 'same').length;
  const canCopy = copyPreviewHasWrites(preview, replace);

  const copy = async () => {
    setBusy(true);
    const result = await api.copy(added + updated);
    setBusy(false);
    if (result.failed) { setFailed(result.failed); setStep('done'); return; }
    onDone([added ? added + ' added at the end' : '', updated ? updated + ' updated' : ''].filter(Boolean).join(', ') + '.');
  };

  let body;
  if (step === 'service') {
    body = services === 'loading' ? <p className="v3-act-status" role="status"><Spinner /> Loading services</p>
      : services === 'error' ? <div role="alert"><Note tone="bad">Could not load services.</Note><div className="v3-act-gap"><Button onClick={() => { setServices('loading'); void api.sources().then(setServices); }}>Try again</Button></div></div>
        : byDay(services, plan, now).length === 0 ? <p className="v3-muted">There is no other service to copy from.</p>
          : byDay(services, plan, now).map((group) => {
            const cut = group.label === 'Earlier' && !more && group.list.length > EARLIER_SHOWN;
            return (
              <section key={group.label} className="p5-cf-g">
                <h3>{group.label}</h3>
                <ul>
                  {(cut ? group.list.slice(0, EARLIER_SHOWN) : group.list).map((service) => (
                    <li key={service.channelId}>
                      <button type="button" onClick={() => void choose(service)}>
                        <span>{serviceLabel(service, now)}</span>
                        <ChevronRightIcon aria-hidden="true" className="v3-ic-s" />
                      </button>
                    </li>
                  ))}
                </ul>
                {cut ? <Button variant="quiet" onClick={() => setMore(true)}>Show {group.list.length - EARLIER_SHOWN} more</Button> : null}
              </section>
            );
          });
  } else if (step === 'rows') {
    body = (
      <>
        <p className="p5-cf-from"><span className="v3-muted">From</span> <b>{source ? serviceLabel(source, now) : ''}</b></p>
        {from === 'loading' ? <p className="v3-act-status" role="status"><Spinner /> Loading rows</p>
          : from === 'error' ? <div role="alert"><Note tone="bad">Could not load this service.</Note><div className="v3-act-gap"><Button onClick={() => { start.stuck = undefined; if (source) void choose(source); }}>Try again</Button></div></div>
            : rows.length === 0 ? <p className="v3-muted">This service has no activities yet.</p> : (
              <>
                <fieldset className="v3-act-set">
                  <legend>Rows ({pick.size} selected)</legend>
                  {rows.length <= COPY_ROWS_LIMIT ? <CheckRow checked={pick.size === rows.length} onChange={(on) => setPick(new Set(on ? rows.map((a) => a.id) : []))}>All {rows.length} rows</CheckRow> : null}
                  {rows.map((a, i) => (
                    <CheckRow key={a.id} checked={pick.has(a.id)} disabled={pick.size >= COPY_ROWS_LIMIT && !pick.has(a.id)} onChange={(on) => setPick(toggled(pick, a.id, on))}
                      hint={a.section ? 'Section' : [formatDuration(a.durationMinutes), a.songItemId ? api.songs[a.songItemId] : ''].filter(Boolean).join(' · ')}>
                      #{i + 1} {a.titleText || 'Untitled activity'}
                    </CheckRow>
                  ))}
                </fieldset>
                <div className="p5-cf-people">
                  <CheckRow checked={people} onChange={setPeople} hint="Leave off to keep the people already in this service.">Include people assignments</CheckRow>
                </div>
                <p className="v3-act-small v3-muted">Length, song, detail and team notes come along. Start times follow from where a row lands. Key roles, roster and preacher notes are not copied.</p>
              </>
            )}
      </>
    );
  } else if (step === 'review') {
    body = (
      <>
        <p className="p5-cf-from"><span className="v3-muted">From</span> <b>{source ? serviceLabel(source, now) : ''}</b></p>
        {live ? <div className="v3-act-gap-b"><Note tone="warn">This service is live. Everyone sees the copied rows at once.</Note></div> : null}
        <p className="v3-muted">New rows go at the end, in their order. Rows with the same title keep their place. Tick a replacement only if you want to change what’s already here.</p>
        <ul className="v3-act-diffs">
          {preview.map((item) => (
            <li key={item.sourceId}>
              <div className="p5-cf-h"><b>{item.title}</b><span>{{ add: 'Add', update: 'Update', conflict: item.updates.length ? 'Differs' : 'Not copied', same: 'Already matches' }[item.kind]}</span></div>
              {landing.has(item.sourceId) ? <p className="v3-act-check-hint">{landing.get(item.sourceId)}</p> : null}
              {item.kind === 'add' ? <p className="v3-act-check-hint">{item.addFields.filter((f) => f.kind !== 'title').map((f) => f.label + ': ' + song(f.text)).join(' · ')}</p> : null}
              {item.notes.map((note) => <p className="v3-act-check-hint" key={note}>{note}</p>)}
              {item.updates.map(({ id, field, base, conflict }) => {
                const words = (song(base.text) || 'Blank') + ' → ' + (song(field.text) || 'Blank');
                return conflict
                  ? <CheckRow key={id} disabled={busy} checked={replace.has(id)} onChange={(on) => setReplace(toggled(replace, id, on))} hint={words}>Replace {field.label}</CheckRow>
                  : <p key={id} className="v3-act-check-hint">{field.label}: {words}</p>;
              })}
            </li>
          ))}
        </ul>
      </>
    );
  } else {
    body = <div role="status"><Note tone="warn"><b>Not everything was copied.</b> {Math.max(added + updated - 1, 0)} rows are in. {failed}</Note></div>;
  }

  const summary = [added ? added + ' new' : '', updated ? updated + ' updated' : '', same ? same + ' the same' : ''].filter(Boolean).join(', ');
  return (
    <Dialog open size="wide" canClose={!busy} onClose={onClose} title={COPY_FROM_LABEL} footer={
      <div className="v3-act-compare-footer">
        {step === 'done' ? <Button onClick={onClose}>Close</Button> : (
          <>
            <Button disabled={busy} onClick={() => (step === 'service' ? onClose() : setStep(step === 'review' ? 'rows' : 'service'))}>{step === 'service' ? 'Cancel' : 'Back'}</Button>
            {step === 'review' ? <span className="p5-cf-sum">{summary}</span> : null}
            {step === 'rows' ? <Button variant="primary" disabled={pick.size === 0 || from === 'loading' || from === 'error'} onClick={() => { setReplace(new Set()); setStep('review'); }}>Preview copy</Button> : null}
            {step === 'review' ? <Button variant="primary" busy={busy} busyLabel="Copying" disabled={!canCopy} onClick={() => void copy()}>Copy rows</Button> : null}
          </>
        )}
      </div>
    }>{body}</Dialog>
  );
}
