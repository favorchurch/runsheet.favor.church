'use client';

import {
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowTopRightOnSquareIcon,
  ArrowsRightLeftIcon,
  ChevronDownIcon,
  ExclamationTriangleIcon,
  PlusIcon,
  SignalSlashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { Button, Menu, SegmentedSwitch, Spinner, VisuallyHidden, cx } from '@/v3/ui';
import { ViewSelector } from '@/v3/workspace/ViewSelector';
import type { TeamViewId } from '@/v3/workspace/model';
import {
  buildComparison,
  shortName,
  timelineForm,
  type CompareCell,
  type CompareRow,
  type CompareService,
  type CompareSlot,
} from './compareModel';
import { compareTargets, serviceParts } from './services';
import type { ServiceActionsApi, ServiceOption } from './types';
import { useLoad } from './useLoad';

/** The most services compare holds at once (Rico, grill Q1-A). */
export const COMPARE_MAX = 4;

type Layout = 'timeline' | 'table';

function label(service: CompareService): string {
  return [service.title, service.time, service.day].filter(Boolean).join(' · ');
}

function useWindowWidth(): number {
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 1280 : window.innerWidth));
  useEffect(() => {
    const sync = () => setWidth(window.innerWidth);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);
  return width;
}

function Mark({ on, inline, small, children }: { on: boolean; inline?: boolean; small?: boolean; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <span className={cx('v3-cmp-diff', inline && 'v3-cmp-in', small && 'v3-cmp-small')}>
      <VisuallyHidden>Differs: </VisuallyHidden>
      {children}
    </span>
  );
}

function Tag({ text }: { text: string }) {
  if (!text) return null;
  return (
    <span className="v3-cmp-tag">
      <ArrowsRightLeftIcon aria-hidden="true" className="v3-ic-s" />
      {text}
    </span>
  );
}

function Head({
  slot,
  canRemove,
  onRemove,
  onRetry,
  onOpen,
}: {
  slot: CompareSlot;
  canRemove: boolean;
  onRemove: () => void;
  onRetry: () => void;
  onOpen: () => void;
}) {
  const { service } = slot;
  return (
    <div className="v3-cmp-head">
      <div className="v3-cmp-head-t">
        <a
          href={`/services/${service.channelId}`}
          title="Open this service"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            onOpen();
          }}
        >
          <span>{service.title || 'Service'}</span>
          <ArrowTopRightOnSquareIcon aria-hidden="true" className="v3-ic-s" />
        </a>
        <span className="v3-cmp-head-s">{[service.time, service.day].filter(Boolean).join(' · ')}</span>
        {slot.status === 'loading' ? (
          <span className="v3-cmp-head-s" role="status">
            <ArrowPathIcon aria-hidden="true" className="v3-ic-s v3-cmp-spin" />
            Reading this service
          </span>
        ) : null}
        {slot.status === 'failed' ? (
          <>
            <span className="v3-cmp-head-s v3-cmp-bad" role="alert">
              Could not read this service.
            </span>
            <Button variant="quiet" className="v3-cmp-retry" onClick={onRetry}>
              Try again
            </Button>
          </>
        ) : null}
      </div>
      <button
        type="button"
        className="v3-btn v3-btn-icon"
        aria-label={`Remove ${label(service)} from compare`}
        disabled={!canRemove}
        onClick={onRemove}
      >
        <XMarkIcon aria-hidden="true" className="v3-ic" />
      </button>
    </div>
  );
}

function TimelineCell({ cell, row }: { cell: CompareCell; row: CompareRow }) {
  const lab = (
    <div className="v3-cmp-lab">
      <b>{cell.service.time}</b>
      {cell.service.day}
    </div>
  );
  if (cell.status === 'loading') {
    return (
      <div className="v3-cmp-cell">
        {lab}
        <div className="v3-cmp-cell-b">
          <i className="v3-cmp-sk v3-cmp-sk-a" />
          <i className="v3-cmp-sk v3-cmp-sk-b" />
        </div>
      </div>
    );
  }
  if (cell.status === 'failed') {
    return (
      <div className="v3-cmp-cell v3-cmp-failed">
        <VisuallyHidden>Could not read this service</VisuallyHidden>
      </div>
    );
  }
  if (cell.status === 'missing') {
    return (
      <div className="v3-cmp-cell">
        {lab}
        <div className="v3-cmp-cell-b">
          <div className="v3-cmp-missing">Not in this service</div>
        </div>
      </div>
    );
  }
  const v = cell.values;
  const d = cell.differs;
  const has = (key: string) => row.fields.some((field) => field.key === key);
  const team = row.extraKeys.includes('team');
  return (
    <div className="v3-cmp-cell">
      {lab}
      <div className="v3-cmp-cell-b">
        <div className="v3-cmp-when">
          <b>{cell.start}</b> ·{' '}
          <Mark on={d.duration} inline>
            {v.duration}
          </Mark>
        </div>
        {has('people') && (v.people || d.people) ? (
          d.people ? <Mark on>{v.people || 'No one'}</Mark> : <div className="v3-cmp-ppl">{v.people}</div>
        ) : null}
        {has('song') && (v.song || d.song) ? (
          d.song ? (
            <Mark on small>
              {v.song || 'No songs'}
            </Mark>
          ) : (
            <div className="v3-cmp-sub">{v.song}</div>
          )
        ) : null}
        {has('detail') && (v.detail || d.detail) ? (
          d.detail ? (
            <Mark on small>
              {v.detail || 'No detail'}
            </Mark>
          ) : (
            <div className="v3-cmp-sub v3-cmp-clamp">{v.detail}</div>
          )
        ) : null}
        {row.extraKeys.map((key) => {
          const any = row.cells.some((other) => other.status === 'ok' && other.differs[key]);
          if (!any && !(team && v[key])) return null;
          const field = row.fields.find((f) => f.key === key);
          return (
            <Fragment key={key}>
              <div className="v3-cmp-fl">{field?.label ?? key}</div>
              {d[key] ? (
                <Mark on small>
                  {v[key] || 'Empty'}
                </Mark>
              ) : (
                <div className="v3-cmp-sub v3-cmp-ink">{v[key] || <span className="v3-muted">Empty</span>}</div>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

function TableCells({ row }: { row: CompareRow }) {
  const shown = row.fields.filter((field) => row.cells.some((cell) => cell.status === 'ok' && cell.values[field.key]));
  const lines = [{ key: 'start', label: 'Start' }, ...shown];
  return (
    <>
      {lines.map((line, index) => (
        <tr key={line.key}>
          <th className="v3-cmp-f" scope="row">
            {line.label}
          </th>
          {row.cells.map((cell) => {
            const key = cell.service.channelId;
            if (cell.status === 'loading') {
              return (
                <td key={key}>
                  <i className="v3-cmp-sk v3-cmp-sk-b" />
                </td>
              );
            }
            if (cell.status === 'failed') return <td key={key} className="v3-cmp-tfail" />;
            if (cell.status === 'missing') {
              return index === 0 ? (
                <td key={key} className="v3-cmp-miss" rowSpan={lines.length}>
                  <span>Not in this service</span>
                </td>
              ) : null;
            }
            if (line.key === 'start') {
              return (
                <td key={key} className="v3-cmp-start">
                  {cell.start}
                </td>
              );
            }
            const value = cell.values[line.key];
            const differs = cell.differs[line.key];
            return (
              <td key={key} className={differs ? 'v3-cmp-d' : value ? undefined : 'v3-cmp-none'}>
                {differs ? <VisuallyHidden>Differs: </VisuallyHidden> : null}
                {value || 'None'}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

function Picker({
  options,
  inCompare,
  status,
  now,
  onPick,
  onClose,
  onRetry,
}: {
  options: ServiceOption[];
  inCompare: ReadonlySet<number>;
  status: 'loading' | 'error' | 'ready';
  now: Date;
  onPick: (option: ServiceOption) => void;
  onClose: () => void;
  onRetry: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const items = () => [...(popRef.current?.querySelectorAll<HTMLButtonElement>('.v3-cmp-opt') ?? [])];

  useEffect(() => {
    if (status !== 'ready') return;
    const first = items().find((item) => item.getAttribute('aria-disabled') !== 'true') ?? items()[0];
    first?.focus();
  }, [status]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    const list = items();
    if (list.length === 0) return;
    event.preventDefault();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    list[next]?.focus();
  };

  let body: ReactNode;
  if (status === 'loading') {
    body = (
      <p className="v3-cmp-state" role="status">
        <Spinner /> Loading services
      </p>
    );
  } else if (status === 'error') {
    body = (
      <div className="v3-note v3-note-bad" role="alert">
        <div>
          <b>Could not list services.</b> Check your connection and try again.
          <div className="v3-cmp-retry-row">
            <Button onClick={onRetry}>Try again</Button>
          </div>
        </div>
      </div>
    );
  } else if (options.length === 0) {
    body = <p className="v3-cmp-state v3-muted">There is no other service to compare with.</p>;
  } else {
    body = options.map((option) => {
      const on = inCompare.has(option.channelId);
      const parts = serviceParts(option, now, { keepCampus: true });
      return (
        <button
          key={option.channelId}
          type="button"
          role="menuitem"
          className="v3-cmp-opt"
          aria-disabled={on || undefined}
          onClick={() => {
            if (!on) onPick(option);
          }}
        >
          <span>{[parts.title, parts.time, parts.day].filter(Boolean).join(' · ')}</span>
          {on ? <span className="v3-cmp-opt-end">In compare</span> : null}
        </button>
      );
    });
  }

  return (
    <>
      <div className="v3-cmp-scrim" aria-hidden="true" onClick={onClose} />
      <div ref={popRef} className="v3-cmp-pop v3-cmp-pick" role="menu" aria-label="Add a service to compare" onKeyDown={onKeyDown}>
        <div className="v3-cmp-cap">Add a service to compare</div>
        {body}
      </div>
    </>
  );
}

export interface CompareViewProps {
  plan: ServicePlan;
  api: Pick<ServiceActionsApi, 'listServices' | 'loadPlan' | 'loadSong'>;
  now: Date;
  /** The team view the workspace is showing; compare starts on it. */
  view?: TeamViewId;
  offline: boolean;
  onClose: () => void;
  /** Opens another service and leaves compare (chip menu). */
  onOpen: (channelId: number) => void;
}

/**
 * Compare services side by side (issue 300, Gold Stamp R1; Rico's amendment 2: opens on the Table
 * layout, the old Runsheet Comparison matrix of field rows by service columns with whole values): read only, for everyone who can read the
 * runsheets, 1 to 4 services in columns with activities lined up by name and every value that
 * differs from the first service marked. Timeline stacks the services on a narrow screen; Table keeps
 * columns and scrolls sideways in its own frame. Every read goes through the same server actions as
 * the workspace, so a service the person may not read is never listed or loaded.
 */
export function CompareView({ plan, api, now, view, offline, onClose, onOpen }: CompareViewProps) {
  const self: CompareService = useMemo(
    () => ({ channelId: plan.channelId, ...serviceParts({ name: plan.name, time: '' }, now, { keepCampus: true }) }),
    [plan.channelId, plan.name, now],
  );
  const [slots, setSlots] = useState<CompareSlot[]>(() => [{ service: self, status: 'ready', plan }]);
  const [picking, setPicking] = useState(true);
  const [layout, setLayout] = useState<Layout>('table');
  const [diffOnly, setDiffOnly] = useState(false);
  const [viewId, setViewId] = useState<TeamViewId>(view ?? 'all');
  const [songs, setSongs] = useState<Record<number, string>>({});
  const [layer, setLayer] = useState<Element | null>(null);
  const requested = useRef(new Set<number>());
  const reads = useRef(new Map<number, number>());
  const addRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const width = useWindowWidth();
  const listing = useLoad(() => api.listServices({ includeArchived: true }), plan.channelId);

  useEffect(() => {
    setLayer(document.querySelector('.v3') ?? document.body);
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  // A real modal: everything outside compare is inert while it is open, so Tab and typing can never
  // reach the workspace behind it. Focus moves in on open and goes back to the opener on close.
  useEffect(() => {
    const node = screenRef.current;
    if (!layer || !node) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const made: HTMLElement[] = [];
    for (let el: HTMLElement | null = node; el && el !== document.body; el = el.parentElement) {
      for (const sibling of Array.from(el.parentElement?.children ?? [])) {
        if (sibling === el || !(sibling instanceof HTMLElement) || sibling.inert) continue;
        sibling.inert = true;
        made.push(sibling);
      }
    }
    if (!node.contains(document.activeElement)) node.focus();
    return () => {
      for (const el of made) el.inert = false;
      if (opener && opener.isConnected) opener.focus();
    };
  }, [layer]);

  // The workspace refreshes its plan when someone else saves; keep this service's column current.
  useEffect(() => {
    setSlots((prev) => prev.map((slot) => (slot.service.channelId === plan.channelId ? { service: self, status: 'ready', plan } : slot)));
  }, [plan, self]);

  const focusAdd = () => addRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  const closePicker = () => {
    setPicking(false);
    focusAdd();
  };
  const open = (channelId: number) => (channelId === plan.channelId ? onClose() : onOpen(channelId));

  // Escape leaves compare; a menu or the picker that handled it first marks it handled.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (picking) {
        setPicking(false);
        addRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      } else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [picking, onClose]);

  // A click outside the picker closes it.
  useEffect(() => {
    if (!picking) return;
    const onDown = (event: PointerEvent) => {
      if (addRef.current && !addRef.current.contains(event.target as Node)) setPicking(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [picking]);

  // Song titles, read once per song across every loaded service (the plan carries only song ids).
  useEffect(() => {
    for (const slot of slots) {
      if (slot.status !== 'ready') continue;
      for (const activity of slot.plan.activities) {
        const id = activity.songItemId;
        if (id === null || requested.current.has(id)) continue;
        requested.current.add(id);
        api.loadSong({ songId: id, title: '' }).then(
          (result) => {
            const title = result.success && result.song ? result.song.cleanTitle || result.song.title : '';
            setSongs((prev) => ({ ...prev, [id]: title || 'Song not found' }));
          },
          () => setSongs((prev) => ({ ...prev, [id]: 'Song not found' })),
        );
      }
    }
  }, [slots, api]);

  const read = useCallback(
    (service: CompareService) => {
      const id = service.channelId;
      const seq = (reads.current.get(id) ?? 0) + 1;
      reads.current.set(id, seq);
      const settle = (next: CompareSlot) =>
        setSlots((prev) => prev.map((slot) => (slot.service.channelId === id ? next : slot)));
      const settleLatest = (next: CompareSlot) => {
        if (reads.current.get(id) === seq) settle(next);
      };
      settle({ service, status: 'loading' });
      api.loadPlan(id).then(
        (result) => settleLatest(result.success ? { service, status: 'ready', plan: result.plan } : { service, status: 'failed' }),
        () => settleLatest({ service, status: 'failed' }),
      );
    },
    [api],
  );

  const add = (option: ServiceOption) => {
    setPicking(false);
    if (slots.length >= COMPARE_MAX || slots.some((slot) => slot.service.channelId === option.channelId)) return;
    const service: CompareService = { channelId: option.channelId, ...serviceParts(option, now, { keepCampus: true }) };
    setSlots((prev) => [...prev, { service, status: 'loading' }]);
    read(service);
  };
  const remove = (channelId: number) =>
    setSlots((prev) => (prev.length > 1 ? prev.filter((slot) => slot.service.channelId !== channelId) : prev));

  const options = useMemo(
    () =>
      listing.state.status === 'ready' && listing.state.data.success
        ? compareTargets({ channelId: plan.channelId, name: plan.name }, listing.state.data.services)
        : [],
    [listing.state, plan.channelId, plan.name],
  );
  const pickerStatus = listing.state.status === 'loading' ? 'loading' : listing.state.status === 'error' || !listing.state.data.success ? 'error' : 'ready';

  const songTitle = useCallback((id: number) => songs[id] ?? '', [songs]);
  const comparison = useMemo(() => buildComparison(slots, viewId, songTitle), [slots, viewId, songTitle]);

  const n = slots.length;
  const full = n >= COMPARE_MAX;
  const form = layout === 'timeline' ? timelineForm(width, n) : 'columns';
  const total = comparison.rows.length;
  const differing = comparison.differCount;
  const rows = diffOnly && comparison.ready.length > 1 ? comparison.rows.filter((row) => row.differs) : comparison.rows;
  const base = comparison.ready[0] ?? self;
  const failed = slots.find((slot) => slot.status === 'failed');
  const loadingSlot = slots.find((slot) => slot.status === 'loading');
  const viewLabel = viewId === 'all' ? '' : viewId.charAt(0).toUpperCase() + viewId.slice(1);

  let strip: ReactNode;
  if (n === 1) {
    strip = (
      <span>
        Add a service to compare with <b>{shortName(base)}</b>.
      </span>
    );
  } else if (comparison.ready.length < 2) {
    strip = loadingSlot ? <span>Reading {shortName(loadingSlot.service)}.</span> : <span>Nothing to compare yet.</span>;
  } else {
    strip = (
      <span>
        <b>{differing ? `${differing} of ${total} activities differ.` : 'No differences.'}</b>{' '}
        {differing
          ? `Marked values differ from ${shortName(base)}, or from the first service that has the activity.`
          : `All ${total} activities match.`}
        {viewLabel ? ` ${viewLabel} view: duration and ${viewId === 'platform' ? 'people' : `${viewLabel} notes`} only.` : ''}
        {full ? ' 4 services is the most.' : ''}
      </span>
    );
  }

  const heads = (slot: CompareSlot) => (
    <Head
      key={slot.service.channelId}
      slot={slot}
      canRemove={n > 1}
      onRemove={() => remove(slot.service.channelId)}
      onRetry={() => read(slot.service)}
      onOpen={() => open(slot.service.channelId)}
    />
  );

  let body: ReactNode;
  if (diffOnly && n > 1 && rows.length === 0 && comparison.ready.length > 1) {
    body = (
      <div className="v3-cmp-empty">
        <b>No differences</b>
        <p>All {total} activities match in these services. Turn off Differences only to read them.</p>
        <Button onClick={() => setDiffOnly(false)}>Show all activities</Button>
      </div>
    );
  } else {
    const content =
      layout === 'table' ? (
        <table className="v3-cmp-tb">
          <colgroup>
            <col className="v3-cmp-f" />
            {slots.map((slot) => (
              <col key={slot.service.channelId} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="v3-cmp-f" scope="col">
                Field
              </th>
              {slots.map((slot) => (
                <th key={slot.service.channelId} scope="col">
                  {heads(slot)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.key}>
                <tr className="v3-cmp-band">
                  <th colSpan={n + 1} scope="colgroup">
                    <div>
                      {row.title}
                      <Tag text={row.tag} />
                    </div>
                  </th>
                </tr>
                <TableCells row={row} />
              </Fragment>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <div className="v3-cmp-heads">
            {slots.map(heads)}
            {n === 1 ? <div /> : null}
          </div>
          {rows.map((row) => (
            <section key={row.key} className="v3-cmp-act" aria-label={row.title}>
              <div className="v3-cmp-act-t">
                <h2>{row.title}</h2>
                <Tag text={row.tag} />
              </div>
              <div className="v3-cmp-cells">
                {row.cells.map((cell) => (
                  <TimelineCell key={cell.service.channelId} cell={cell} row={row} />
                ))}
                {n === 1 ? <div /> : null}
              </div>
            </section>
          ))}
        </>
      );
    const hidden = total - differing;
    body = (
      <>
        {content}
        <p className="v3-cmp-end">
          {diffOnly && n > 1 ? `${hidden} matching ${hidden === 1 ? 'activity is' : 'activities are'} hidden. ` : ''}
          Read only. To change something, open that service.
        </p>
      </>
    );
  }

  const chips = slots.map((slot) => {
    const bad = slot.status === 'failed';
    return (
      <Menu
        key={slot.service.channelId}
        label={label(slot.service)}
        triggerClassName={cx('v3-cmp-chip', bad && 'v3-cmp-chip-bad')}
        placement="start"
        caption={label(slot.service)}
        trigger={
          <>
            {bad ? <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" /> : null}
            <b>{slot.service.time}</b>
            {slot.service.day}
            <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
          </>
        }
        items={[
          {
            id: 'open',
            label: 'Open this service',
            icon: <ArrowTopRightOnSquareIcon aria-hidden="true" className="v3-ic" />,
            onSelect: () => open(slot.service.channelId),
          },
          {
            id: 'remove',
            label: 'Remove from compare',
            icon: <XMarkIcon aria-hidden="true" className="v3-ic" />,
            disabled: n <= 1,
            onSelect: () => remove(slot.service.channelId),
          },
        ]}
      />
    );
  });

  const screen = (
    <div
      ref={screenRef}
      tabIndex={-1}
      className="v3-cmp"
      role="dialog"
      aria-modal="true"
      aria-label="Compare services"
      data-form={form}
      data-layout={layout}
      style={{ '--n': n === 1 && layout === 'timeline' ? 2 : n } as CSSProperties}
    >
      <header className="v3-cmp-top">
        <button type="button" className="v3-btn v3-btn-icon" aria-label={`Back to ${label(self)}`} onClick={onClose}>
          <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
        </button>
        <div className="v3-cmp-ttl">
          <h1>Compare services</h1>
          <p>
            {n} of {COMPARE_MAX} services · Read only
          </p>
        </div>
        <div className="v3-cmp-tools">
          <div className="v3-cmp-row2">
            <SegmentedSwitch
              label="Layout"
              value={layout}
              onChange={setLayout}
              options={[
                { value: 'timeline', label: 'Timeline' },
                { value: 'table', label: 'Table' },
              ]}
            />
            <button type="button" className="v3-cmp-sw" role="switch" aria-checked={diffOnly} onClick={() => setDiffOnly((on) => !on)}>
              <i aria-hidden="true" />
              Differences only
            </button>
          </div>
          <div className="v3-cmp-add-wrap" ref={addRef}>
            <button
              type="button"
              className="v3-btn v3-cmp-add"
              aria-haspopup="menu"
              aria-expanded={picking}
              disabled={full || offline}
              onClick={() => setPicking((open) => !open)}
            >
              <PlusIcon aria-hidden="true" className="v3-ic" />
              <span>
                Add<span className="v3-cmp-long"> service</span>
              </span>
            </button>
            {picking && !full && !offline ? (
              <Picker
                options={options}
                inCompare={new Set(slots.map((slot) => slot.service.channelId))}
                status={pickerStatus}
                now={now}
                onPick={add}
                onClose={closePicker}
                onRetry={listing.retry}
              />
            ) : null}
          </div>
        </div>
      </header>
      {offline ? (
        <div className="v3-cmp-alert">
          <div className="v3-note v3-note-warn" role="status">
            <SignalSlashIcon aria-hidden="true" className="v3-ic" />
            <span>
              <b>You are offline.</b> This shows what was already loaded. Adding a service needs a connection.
            </span>
          </div>
        </div>
      ) : null}
      <div className="v3-cmp-chips" aria-label="Services in compare">
        {chips}
      </div>
      {failed && form === 'stacked' && layout === 'timeline' ? (
        <div className="v3-cmp-alert">
          <div className="v3-note v3-note-bad" role="alert">
            <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
            <span>
              <b>Could not read {shortName(failed.service)}.</b> The others are still compared.
            </span>
            <Button onClick={() => read(failed.service)}>Try again</Button>
          </div>
        </div>
      ) : null}
      <div className="v3-cmp-strip" role="status">
        {strip}
      </div>
      <div className="v3-cmp-body" role="region" tabIndex={0} aria-label="Comparison">
        {body}
      </div>
      <ViewSelector value={viewId} onChange={setViewId} />
    </div>
  );

  return layer ? createPortal(screen, layer) : null;
}
