'use client';

import {
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowTopRightOnSquareIcon,
  ArrowsRightLeftIcon,
  CheckIcon,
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
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { Button, SegmentedSwitch, Spinner, VisuallyHidden, cx } from '@/v3/ui';
import { ViewSelector } from '@/v3/workspace/ViewSelector';
import type { TeamViewId } from '@/v3/workspace/model';
import {
  buildComparison,
  compactName,
  compactTime,
  differenceSignature,
  shortName,
  timelineForm,
  type CompareCell,
  type CompareRow,
  type CompareService,
  type CompareSlot,
  type OkCell,
} from './compareModel';
import { diffBlocks, sameTokens, type Fmt, type Tok, type TokDiff } from './richDiff';
import { compareTargets, copyTargets, serviceParts } from './services';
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

function wrapFormat(fmt: Fmt, child: ReactNode, key: number): ReactNode {
  switch (fmt.tag) {
    case 'strong':
      return <strong key={key}>{child}</strong>;
    case 'em':
      return <em key={key}>{child}</em>;
    case 'u':
      return <u key={key}>{child}</u>;
    case 's':
      return <s key={key}>{child}</s>;
    case 'code':
      return <code key={key}>{child}</code>;
    case 'mark':
      return (
        <mark key={key} style={fmt.color ? { backgroundColor: fmt.color } : undefined}>
          {child}
        </mark>
      );
    default:
      return (
        <span key={key} style={fmt.color ? { color: fmt.color } : undefined}>
          {child}
        </span>
      );
  }
}

const fmtKey = (f: readonly Fmt[]) => f.map((x) => x.tag + (x.color ?? '')).join(',');

/** Words with their formatting: tokens of the same formatting read as one stretch. */
function Words({ toks }: { toks: readonly Tok[] }) {
  const segments: Array<{ f: Fmt[]; text: string; sp: boolean }> = [];
  toks.forEach((k, i) => {
    const last = segments[segments.length - 1];
    if (last && fmtKey(last.f) === fmtKey(k.f)) last.text += (i > 0 && k.sp ? ' ' : '') + k.t;
    else segments.push({ f: k.f, text: k.t, sp: i > 0 && k.sp });
  });
  return (
    <>
      {segments.map((s, i) => (
        <Fragment key={i}>
          {s.sp ? ' ' : ''}
          {s.f.reduce<ReactNode>((child, fmt, at) => wrapFormat(fmt, child, at), s.text)}
        </Fragment>
      ))}
    </>
  );
}

/** One word-marked value (design C2, AC8): removed words struck, added words highlighted, an arrow between. */
function Diff({ d }: { d: TokDiff }) {
  const blocks = diffBlocks(d);
  const inner = (runs: ReturnType<typeof diffBlocks>[number]['runs']) =>
    runs.map((run, i) => (
      <Fragment key={i}>
        {run.arrow ? (
          <span className="v3-cmp-arr" aria-hidden="true">
            →
          </span>
        ) : run.lead ? (
          ' '
        ) : null}
        {run.kind === 'same' ? <Words toks={run.toks} /> : null}
        {run.kind === 'del' ? (
          <del className="v3-cmp-x">
            <VisuallyHidden>Removed: </VisuallyHidden>
            <Words toks={run.toks} />
          </del>
        ) : null}
        {run.kind === 'ins' ? (
          <ins className="v3-cmp-n">
            <VisuallyHidden>Added: </VisuallyHidden>
            <Words toks={run.toks} />
          </ins>
        ) : null}
      </Fragment>
    ));
  if (!d.hasList) {
    return (
      <>
        {blocks.map((b, i) => (
          <Fragment key={i}>
            {i > 0 ? ' ' : ''}
            {inner(b.runs)}
          </Fragment>
        ))}
      </>
    );
  }
  const out: ReactNode[] = [];
  let list: { type: 'ul' | 'ol'; items: ReactNode[] } | null = null;
  const close = () => {
    if (!list) return;
    const List = list.type;
    out.push(<List key={out.length}>{list.items}</List>);
    list = null;
  };
  blocks.forEach((b, i) => {
    if (b.li) {
      if (list && list.type !== b.li) close();
      if (!list) list = { type: b.li, items: [] };
      list.items.push(<li key={i}>{inner(b.runs)}</li>);
    } else {
      close();
      out.push(<p key={'p' + i}>{inner(b.runs)}</p>);
    }
  });
  close();
  return <>{out}</>;
}

function Tags({ tags }: { tags: readonly string[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="v3-cmp-tags">
      {tags.map((tag) => (
        <span key={tag} className="v3-cmp-tag">
          <ArrowsRightLeftIcon aria-hidden="true" className="v3-ic-s" />
          {tag}
        </span>
      ))}
    </span>
  );
}

const has = (row: CompareRow, key: string) => row.fields.some((field) => field.key === key);

/** A value as the cell shows it: word marks against the reference, or the value as it is. */
function Val({ cell, field }: { cell: OkCell; field: string }) {
  if (field === 'duration') {
    if (!cell.differs.duration) return <>{cell.values.duration}</>;
    // A differing duration is wholly highlighted, never struck (Rico R3, AC16).
    return (
      <ins className="v3-cmp-n">
        <VisuallyHidden>Differs: </VisuallyHidden>
        {cell.values.duration}
      </ins>
    );
  }
  const d = cell.diffs[field];
  if (d?.changed) return <Diff d={d} />;
  const toks = cell.toks[field] ?? [];
  return toks.length ? <Diff d={sameTokens(toks)} /> : null;
}

const filled = (cell: OkCell, field: string) => (cell.toks[field]?.length ?? 0) > 0 || Boolean(cell.diffs[field]?.changed);

/** The row title: with two services the change sits inline (AC2); with more, the first service's. */
function RowTitle({ row }: { row: CompareRow }) {
  const other = row.present[1];
  if (row.present.length === 2 && row.titleDiffers && other.titleDiff) return <Diff d={other.titleDiff} />;
  return <>{row.title}</>;
}

function SameDuration({ row }: { row: CompareRow }) {
  if (!row.same.duration || !row.present[0]) return null;
  return <span className="v3-cmp-dur">{row.present[0].values.duration}</span>;
}

/** People, songs and Detail that read the same in every service, shown once (design C4). */
function sharedParts(row: CompareRow, stacked: boolean): ReactNode[] {
  const ref = row.present[0];
  if (!ref) return [];
  const parts: ReactNode[] = [];
  if (has(row, 'people') && row.same.people && ref.values.people) {
    parts.push(
      <div key="p" className="v3-cmp-ppl">
        {ref.values.people}
      </div>,
    );
  }
  if (has(row, 'song') && row.same.song && ref.values.song) {
    parts.push(
      <div key="s" className="v3-cmp-sub">
        {ref.values.song}
      </div>,
    );
  }
  if (has(row, 'detail') && row.same.detail && filled(ref, 'detail')) {
    parts.push(
      <div key="d" className={cx('v3-cmp-sub v3-cmp-rt', stacked ? 'v3-cmp-clamp1' : 'v3-cmp-clamp')}>
        <Val cell={ref} field="detail" />
      </div>,
    );
  }
  return parts;
}

/** Team notes shown in Timeline: those that differ somewhere, and a team view's own note. */
function noteKeys(row: CompareRow): string[] {
  return row.extraKeys.filter((key) => !row.same[key] || (key === 'team' && row.present.some((cell) => filled(cell, key))));
}

interface CellBodyProps {
  row: CompareRow;
  cell: OkCell;
  stacked: boolean;
  /** Also show what is the same everywhere (the activity is missing somewhere, or one phone row holds all). */
  full: boolean;
  refGroup: boolean;
}

/** What one service shows for an activity: only the fields that differ (AC18 to AC22). */
function CellBody({ row, cell, stacked, full, refGroup }: CellBodyProps) {
  const multi = row.present.length > 2;
  const when: ReactNode[] = [];
  if (!stacked) when.push(<b key="s">{cell.start}</b>);
  if (!row.same.duration) when.push(<Val key="d" cell={cell} field="duration" />);
  if (has(row, 'people') && !row.same.people) {
    when.push(
      <span key="p" className="v3-cmp-ppl">
        {filled(cell, 'people') ? <Val cell={cell} field="people" /> : 'No one'}
      </span>,
    );
  }
  return (
    <>
      {multi && cell.titleDiff?.changed ? (
        <div className="v3-cmp-tv">
          <Diff d={cell.titleDiff} />
        </div>
      ) : null}
      {cell.moved ? <div className="v3-cmp-moved">{cell.moved}</div> : null}
      {when.length ? (
        <div className="v3-cmp-when">
          {when.map((part, i) => (
            <Fragment key={i}>
              {i > 0 ? ' · ' : ''}
              {part}
            </Fragment>
          ))}
        </div>
      ) : null}
      {full ? sharedParts(row, stacked) : null}
      {has(row, 'song') && !row.same.song ? <div className="v3-cmp-sub">{filled(cell, 'song') ? <Val cell={cell} field="song" /> : 'No songs'}</div> : null}
      {has(row, 'detail') && !row.same.detail ? (
        <div className={cx('v3-cmp-sub v3-cmp-rt v3-cmp-ink', stacked && refGroup && 'v3-cmp-clamp')}>
          {filled(cell, 'detail') ? <Val cell={cell} field="detail" /> : <span className="v3-muted">No detail</span>}
        </div>
      ) : null}
      {noteKeys(row).map((key) => (
        <div key={key} className="v3-cmp-note v3-cmp-rt">
          <span className="v3-cmp-fl">{row.fields.find((f) => f.key === key)?.label ?? key}</span>
          {filled(cell, key) ? <Val cell={cell} field={key} /> : <span className="v3-muted">Empty</span>}
        </div>
      ))}
    </>
  );
}

function Skeleton() {
  return (
    <>
      <i className="v3-cmp-sk v3-cmp-sk-a" />
      <i className="v3-cmp-sk v3-cmp-sk-b" />
    </>
  );
}

function Missing() {
  return <div className="v3-cmp-missing">Not in this service</div>;
}

/** Phone Timeline: services that say the same thing share one row, labelled with each service (AC19, AC24). */
function StackedCells({ row, reference }: { row: CompareRow; reference: CompareService }) {
  const groups: Array<{ key: string; cells: CompareCell[] }> = [];
  for (const cell of row.cells) {
    if (cell.status === 'failed') continue;
    const key = cell.status === 'ok' ? 'ok:' + differenceSignature(row, cell) : cell.status + cell.service.channelId;
    const group = groups.find((g) => g.key === key);
    if (group) group.cells.push(cell);
    else groups.push({ key, cells: [cell] });
  }
  const one = groups.length === 1 || row.gap;
  const shared = one ? [] : sharedParts(row, true);
  return (
    <>
      {shared.length ? <div className="v3-cmp-shared">{shared}</div> : null}
      <div className="v3-cmp-cells">
        {groups.map((group) => {
          const first = group.cells[0];
          return (
            <div key={group.key} className="v3-cmp-cell">
              <div className="v3-cmp-lab">
                {group.cells.map((cell) => {
                  const s = cell.service;
                  const campus = s.campus && s.campus !== reference.campus ? s.campus + ' ' : '';
                  return (
                    <Fragment key={s.channelId}>
                      <b>{campus + compactTime(s.time)}</b>
                      <span>{cell.status === 'ok' ? cell.start : ''}</span>
                      {s.day !== reference.day ? <i>{s.day}</i> : null}
                    </Fragment>
                  );
                })}
              </div>
              <div className="v3-cmp-cell-b">
                {first.status === 'ok' ? (
                  <CellBody row={row} cell={first} stacked full={one} refGroup={group.cells.includes(row.present[0])} />
                ) : first.status === 'loading' ? (
                  <Skeleton />
                ) : (
                  <Missing />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Desktop and tablet Timeline: one column per service under a shared title (AC20, AC21). */
function ColumnCells({ row, pad }: { row: CompareRow; pad: boolean }) {
  const shared = row.gap ? [] : sharedParts(row, false);
  return (
    <>
      {shared.length ? <div className="v3-cmp-shared">{shared}</div> : null}
      <div className="v3-cmp-cells">
        {row.cells.map((cell) => (
          <div key={cell.service.channelId} className={cx('v3-cmp-cell', cell.status === 'failed' && 'v3-cmp-failed')}>
            {cell.status === 'failed' ? (
              <VisuallyHidden>Could not read this service</VisuallyHidden>
            ) : (
              <div className="v3-cmp-cell-b">
                {cell.status === 'ok' ? <CellBody row={row} cell={cell} stacked={false} full={row.gap} refGroup={false} /> : null}
                {cell.status === 'loading' ? <Skeleton /> : null}
                {cell.status === 'missing' ? <Missing /> : null}
              </div>
            )}
          </div>
        ))}
        {pad ? <div /> : null}
      </div>
    </>
  );
}

/** Table: field rows by service columns; a value the same everywhere is one cell across (AC23). */
function TableCells({ row }: { row: CompareRow }) {
  const lines: Array<{ key: string; label: string }> = [];
  if (row.present.length > 2 && row.titleDiffers) lines.push({ key: 'title', label: 'Title' });
  lines.push({ key: 'start', label: 'Start' });
  for (const field of row.fields) {
    if (field.key === 'duration') {
      if (!row.same.duration) lines.push(field);
    } else if (row.present.some((cell) => filled(cell, field.key))) lines.push(field);
  }
  const allOk = row.cells.every((cell) => cell.status === 'ok');
  return (
    <>
      {lines.map((line, index) => {
        const long = line.key !== 'duration' && line.key !== 'people' && line.key !== 'start' && line.key !== 'title';
        const shared = allOk && row.cells.length > 1 && line.key !== 'start' && line.key !== 'title' && row.same[line.key];
        return (
          <tr key={line.key}>
            <th className="v3-cmp-f" scope="row">
              {line.label}
            </th>
            {shared ? (
              <td className={cx('v3-cmp-rt v3-cmp-one', long && 'v3-cmp-long-t')} colSpan={row.cells.length}>
                <Val cell={row.present[0]} field={line.key} />
              </td>
            ) : (
              row.cells.map((cell) => {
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
                      {cell.moved ? <span className="v3-cmp-moved"> · {cell.moved}</span> : null}
                    </td>
                  );
                }
                if (line.key === 'title') {
                  const changed = Boolean(cell.titleDiff?.changed);
                  return (
                    <td key={key} className={changed ? 'v3-cmp-d' : undefined}>
                      <b>{changed && cell.titleDiff ? <Diff d={cell.titleDiff} /> : cell.title}</b>
                    </td>
                  );
                }
                const changed = cell.differs[line.key];
                return (
                  <td key={key} className={cx('v3-cmp-rt', changed && 'v3-cmp-d', long && 'v3-cmp-long-t')}>
                    {filled(cell, line.key) ? <Val cell={cell} field={line.key} /> : <span className="v3-muted">Empty</span>}
                  </td>
                );
              })
            )}
          </tr>
        );
      })}
    </>
  );
}

/** Minutes past midnight of "11:00 AM", for ordering the toggles. */
function clockMinutes(time: string): number {
  const match = time.match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);
  if (!match) return Number.MAX_SAFE_INTEGER;
  return ((Number(match[1]) % 12) + (match[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(match[2]);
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
  /** Opens another service and leaves compare (column heading link). */
  onOpen: (channelId: number) => void;
  /** Dev fixtures only: services, layout and switch to start with. */
  initial?: { with?: number[]; layout?: Layout; diffOnly?: boolean };
}

function compareService(option: Pick<ServiceOption, 'channelId' | 'name' | 'time'>, now: Date): CompareService {
  return { channelId: option.channelId, ...serviceParts(option, now, { keepCampus: true }), campus: extractRunsheetCampus(option.name) ?? undefined };
}

/**
 * Compare services side by side (issue 300; issue 323 design rev 2): read only, for everyone who can
 * read the runsheets, 1 to 4 services with activities paired by title and place (near-same titles
 * pair, issue 323 C1) and every value diffed word by word against the first service that has the
 * activity (C2). Quick toggles add the other services of the same day (C6). Timeline stacks the
 * services under 720 wide; Table keeps columns and scrolls sideways in its own frame. Every read goes
 * through the same server actions as the workspace, so a service the person may not read is never
 * listed or loaded.
 */
export function CompareView({ plan, api, now, view, offline, onClose, onOpen, initial }: CompareViewProps) {
  const self: CompareService = useMemo(() => compareService({ channelId: plan.channelId, name: plan.name, time: '' }, now), [plan.channelId, plan.name, now]);
  const [slots, setSlots] = useState<CompareSlot[]>(() => [{ service: self, status: 'ready', plan }]);
  const [picking, setPicking] = useState(false);
  const [layout, setLayout] = useState<Layout>(initial?.layout ?? 'table');
  const [diffOnly, setDiffOnly] = useState(initial?.diffOnly ?? false);
  const [viewId, setViewId] = useState<TeamViewId>(view ?? 'all');
  const [songs, setSongs] = useState<Record<number, string>>({});
  const [layer, setLayer] = useState<Element | null>(null);
  const requested = useRef(new Set<number>());
  const reads = useRef(new Map<number, number>());
  const started = useRef(false);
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
    const service = compareService(option, now);
    setSlots((prev) => [...prev, { service, status: 'loading' }]);
    read(service);
  };
  const remove = (channelId: number) =>
    setSlots((prev) => (prev.length > 1 ? prev.filter((slot) => slot.service.channelId !== channelId) : prev));

  const services = useMemo(
    () => (listing.state.status === 'ready' && listing.state.data.success ? listing.state.data.services : []),
    [listing.state],
  );
  const options = useMemo(() => compareTargets({ channelId: plan.channelId, name: plan.name }, services), [services, plan.channelId, plan.name]);
  const pickerStatus = listing.state.status === 'loading' ? 'loading' : listing.state.status === 'error' || !listing.state.data.success ? 'error' : 'ready';

  // Dev fixtures start with services already in compare.
  useEffect(() => {
    if (started.current || !initial?.with?.length || services.length === 0) return;
    started.current = true;
    const picked = initial.with.map((id) => services.find((s) => s.channelId === id)).filter((s): s is ServiceOption => Boolean(s));
    const made = picked.slice(0, COMPARE_MAX - 1).map((option) => compareService(option, now));
    setSlots((prev) => [...prev, ...made.map((service): CompareSlot => ({ service, status: 'loading' }))]);
    for (const service of made) read(service);
  }, [initial, services, now, read]);

  const songTitle = useCallback((id: number) => songs[id] ?? '', [songs]);
  const comparison = useMemo(() => buildComparison(slots, viewId, songTitle), [slots, viewId, songTitle]);

  const n = slots.length;
  const full = n >= COMPARE_MAX;
  const phone = timelineForm(width) === 'stacked';
  const form = phone ? 'stacked' : 'columns';
  const total = comparison.rows.length;
  const differing = comparison.differCount;
  const rows = diffOnly && comparison.ready.length > 1 ? comparison.rows.filter((row) => row.differs) : comparison.rows;
  const base = comparison.ready[0] ?? self;
  const baseName = compactTime(base.time);
  const failed = slots.find((slot) => slot.status === 'failed');
  const loadingSlot = slots.find((slot) => slot.status === 'loading');

  // Quick toggles (design C6): every other service of the same campus and day, in time order, then
  // any service added from another day or campus.
  const toggles = useMemo(() => {
    const siblings = copyTargets({ channelId: plan.channelId, name: plan.name }, services)
      .filter((s) => s.channelId !== plan.channelId)
      .map((option) => ({ option, service: compareService(option, now) }))
      .sort((a, b) => clockMinutes(a.service.time) - clockMinutes(b.service.time));
    const ids = new Set(siblings.map((s) => s.service.channelId));
    const extra = slots
      .filter((slot) => slot.service.channelId !== plan.channelId && !ids.has(slot.service.channelId))
      .map((slot) => ({ option: null as ServiceOption | null, service: slot.service }));
    return [...siblings.map((s) => ({ option: s.option as ServiceOption | null, service: s.service, sibling: true })), ...extra.map((e) => ({ ...e, sibling: false }))];
  }, [services, slots, plan.channelId, plan.name, now]);

  const quick = (
    <div className="v3-cmp-quick" role="group" aria-label="Services on the same day">
      <span className="v3-cmp-quick-l">
        <b>{compactTime(self.time)}</b> with
      </span>
      {toggles.map(({ option, service, sibling }) => {
        const slot = slots.find((s) => s.service.channelId === service.channelId);
        const on = Boolean(slot);
        const blocked = !on && (full || offline);
        const state = slot && slot.status !== 'ready' ? slot.status : undefined;
        return (
          <button
            key={service.channelId}
            type="button"
            className="v3-cmp-qt"
            aria-pressed={on}
            aria-disabled={blocked || undefined}
            data-state={state}
            title={blocked ? (full ? 'Compare holds 4 services' : 'Needs a connection') : undefined}
            aria-label={on ? 'Remove ' + label(service) + ' from compare' : 'Compare with ' + label(service)}
            onClick={() => {
              if (on) remove(service.channelId);
              else if (!blocked && option) add(option);
            }}
          >
            {state === 'loading' ? (
              <ArrowPathIcon aria-hidden="true" />
            ) : state === 'failed' ? (
              <ExclamationTriangleIcon aria-hidden="true" />
            ) : (
              <CheckIcon aria-hidden="true" />
            )}
            {sibling ? compactTime(service.time) : compactName(service, self)}
          </button>
        );
      })}
    </div>
  );

  let strip: ReactNode;
  if (n === 1) {
    strip = (
      <span>
        Pick a service to compare with <b>{[baseName, base.day].filter(Boolean).join(' ')}</b>.
      </span>
    );
  } else if (comparison.ready.length < 2) {
    strip = loadingSlot ? <span>Reading {shortName(loadingSlot.service)}.</span> : <span>Nothing to compare yet.</span>;
  } else if (differing === 0) {
    strip = (
      <span>
        <b>No differences.</b> These {comparison.ready.length} services match.
      </span>
    );
  } else {
    strip = (
      <>
        <span>
          <b>
            {differing} of {total} activities differ
          </b>{' '}
          from {baseName}
          <span className="v3-cmp-long">, or from the first service that has the activity</span>.
        </span>
        <span className="v3-cmp-key" aria-hidden="true">
          <del className="v3-cmp-x">{baseName} wording</del>
          <ins className="v3-cmp-n">changed</ins>
        </span>
      </>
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
  if (n === 1) {
    body = (
      <div className="v3-cmp-empty">
        <b>Nothing to compare yet</b>
        <p>Tap a time above to compare it with {baseName}, or use Add for a service on another day or campus.</p>
      </div>
    );
  } else if (diffOnly && rows.length === 0 && comparison.ready.length > 1) {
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
                      <span>
                        <RowTitle row={row} />
                      </span>
                      <SameDuration row={row} />
                      <Tags tags={row.tags} />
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
          {phone ? null : <div className="v3-cmp-heads">{slots.map(heads)}</div>}
          {rows.map((row) => (
            <section key={row.key} className="v3-cmp-act" aria-label={row.title}>
              <div className="v3-cmp-act-t">
                <div className="v3-cmp-tt">
                  <h2>
                    <RowTitle row={row} />
                  </h2>
                  <SameDuration row={row} />
                </div>
                <Tags tags={row.tags} />
              </div>
              {row.uncertain ? <p className="v3-cmp-pairnote">Paired by its place in the order. The titles are only partly the same.</p> : null}
              {phone ? <StackedCells row={row} reference={base} /> : <ColumnCells row={row} pad={false} />}
            </section>
          ))}
        </>
      );
    const hidden = total - differing;
    body = (
      <>
        {content}
        <p className="v3-cmp-end">
          {diffOnly ? hidden + ' matching ' + (hidden === 1 ? 'activity is' : 'activities are') + ' hidden. ' : ''}
          Read only. To change something, open that service.
        </p>
      </>
    );
  }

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
      style={{ '--n': n } as CSSProperties}
    >
      <header className="v3-cmp-top">
        <button type="button" className="v3-btn v3-btn-icon" aria-label={'Back to ' + label(self)} onClick={onClose}>
          <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
        </button>
        <div className="v3-cmp-ttl">
          <h1>Compare services</h1>
          <p>
            {n} of {COMPARE_MAX} services · Read only
          </p>
        </div>
        <div className="v3-cmp-tools">
          {phone ? null : quick}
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
      {phone ? <div className="v3-cmp-chips">{quick}</div> : null}
      {failed && phone && layout === 'timeline' ? (
        <div className="v3-cmp-alert">
          <div className="v3-note v3-note-bad" role="alert">
            <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
            <span>
              <b>Could not read {compactName(failed.service, self)}.</b> The others are still compared.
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
