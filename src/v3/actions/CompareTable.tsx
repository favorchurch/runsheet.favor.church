'use client';

import { ArrowPathIcon, ArrowTopRightOnSquareIcon, ArrowsRightLeftIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { Fragment, useEffect, useMemo, useRef, type CSSProperties, type FocusEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Button, EmptyValue, VisuallyHidden, cx } from '@/v3/ui';
import type { TeamViewId } from '@/v3/workspace/model';
import { formatServiceTime } from './services';
import {
  buildComparison,
  compactName,
  compactTime,
  shortName,
  type CompareCell,
  type CompareRow,
  type CompareService,
  type CompareSlot,
  type OkCell,
} from './compareModel';
import { diffBlocks, sameTokens, type Fmt, type Tok, type TokDiff } from './richDiff';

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

/**
 * One value as this service has it, the words that differ from the reference highlighted (design C2).
 * Removed words are not shown: the reference's own column already reads them (Rico, compare R4).
 */
export function Diff({ d }: { d: TokDiff }) {
  const blocks = diffBlocks({
    ...d,
    ops: d.ops.filter((op) => op.op !== 'del'),
  });
  const inner = (runs: ReturnType<typeof diffBlocks>[number]['runs']) =>
    runs.map((run, i) => (
      <Fragment key={i}>
        {run.lead ? ' ' : null}
        {run.kind === 'ins' ? (
          <ins className="v3-cmp-n">
            <VisuallyHidden>Added: </VisuallyHidden>
            <Words toks={run.toks} />
          </ins>
        ) : (
          <Words toks={run.toks} />
        )}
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

/** A value as the cell shows it: the differing words highlighted, or the value as it is. */
function Val({ cell, field }: { cell: OkCell; field: string }) {
  if (field === 'duration') {
    if (!cell.differs.duration) return <>{tightDuration(cell.values.duration)}</>;
    // A differing duration is wholly highlighted (Rico R3, AC16).
    return (
      <ins className="v3-cmp-n">
        <VisuallyHidden>Differs: </VisuallyHidden>
        {tightDuration(cell.values.duration)}
      </ins>
    );
  }
  const d = cell.diffs[field];
  if (d?.changed) return <Diff d={d} />;
  const toks = cell.toks[field] ?? [];
  return toks.length ? <Diff d={sameTokens(toks)} /> : null;
}

const filled = (cell: OkCell, field: string) => (cell.toks[field]?.length ?? 0) > 0 || Boolean(cell.diffs[field]?.changed);

/** "15 min" kept on one line with a narrow no-break space; no time at all reads as a dash. */
export function tightDuration(duration: string): string {
  return duration === '0 min' ? '–' : duration.replace(/ min$/, '\u202Fmin');
}

function Skeleton() {
  return <i className="v3-cmp-sk v3-cmp-sk-b" />;
}

/** Which control left compare (its data-cmp-return) and, for a time, the activity's band title. */
export interface OpenedFrom {
  control: string;
  title?: string;
}

/** Opens a service from compare: from its heading, or at one activity from that activity's time. */
export type OpenService = (channelId: number, activityId?: number, from?: OpenedFrom) => void;

/**
 * Where a compared service opens: its workspace, at one activity when given (the route opens that
 * activity's editor for a planner who may edit now, and scrolls to it for everyone else).
 */
export function serviceHref(channelId: number, activityId?: number): string {
  return `/services/${channelId}` + (activityId === undefined ? '' : `?activity=${activityId}`);
}

/**
 * A plain click opens the service in the app; a modified or middle click is left to the browser,
 * so it still opens a new tab or window.
 */
function openInApp(event: MouseEvent<HTMLAnchorElement>, open: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  open();
}

/** The `data-cmp-return` value of a compared service's Edit (or Open) icon: focus returns to it after Back. */
export function editKey(channelId: number): string {
  return `edit:${channelId}`;
}

/** The `data-cmp-return` value of an activity's start time in one service's column. */
export function timeKey(channelId: number, activityId: number): string {
  return `at:${channelId}:${activityId}`;
}

/** A slot whose service has no time in its name takes the start clock of its plan once that has read. */
function withStartTime(slot: CompareSlot): CompareSlot {
  if (slot.service.time || slot.status !== 'ready' || !slot.plan.serviceStart) return slot;
  const time = formatServiceTime(slot.plan.serviceStart);
  return time ? { ...slot, service: { ...slot.service, time } } : slot;
}

/** What a service's column is headed with: "4PM", "BNE 9AM". */
function headName(service: CompareService, reference: CompareService): string {
  return compactName(service, reference) || service.title || 'Service';
}

/**
 * A service's column heading (issue 330): its time as a plain heading with a quiet Edit icon beside it,
 * a link to that service (a viewer who cannot edit gets the open-in icon instead, never a pencil), and its
 * title and day under it, and how its read went. This service's own column says so on wide screens.
 */
export function Head({
  slot,
  reference,
  editable = false,
  onOpen,
  onRetry,
}: {
  slot: CompareSlot;
  /** This service: other services are named against it ("4PM", "BNE 9AM"). */
  reference: CompareService;
  /** The person may edit this service: the icon is the pencil and says Edit. */
  editable?: boolean;
  onOpen: (control: string) => void;
  onRetry: () => void;
}) {
  const { service } = slot;
  const name = headName(service, reference);
  const Icon = editable ? PencilSquareIcon : ArrowTopRightOnSquareIcon;
  const verb = editable ? 'Edit' : 'Open';
  return (
    <div className="v3-cmp-head">
      <div className="v3-cmp-head-t">
        <div className="v3-cmp-hn">
          <span className="v3-cmp-time">{name}</span>
          <a
            className="v3-cmp-edit"
            href={serviceHref(service.channelId)}
            aria-label={`${verb} ${name} service`}
            data-cmp-return={editKey(service.channelId)}
            data-stays-on-page={service.channelId === reference.channelId ? '' : undefined}
            onClick={(event) => openInApp(event, () => onOpen(editKey(service.channelId)))}
          >
            <Icon aria-hidden="true" />
            <span className="v3-cmp-tip" aria-hidden="true">
              {verb} {name}
            </span>
          </a>
          {service.channelId === reference.channelId ? <span className="v3-cmp-cur">This service</span> : null}
        </div>
        <span className="v3-cmp-head-s">{[service.title, service.day].filter(Boolean).join(' · ')}</span>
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
    </div>
  );
}

/**
 * Phones only (under 600, actions.css): the service names again, stuck under the workspace header once the
 * column headings have scrolled past it. The table's sideways scroll box keeps its own headings from
 * following the page, so this repeats them outside it and follows that box sideways. It is hidden from
 * screen readers (the column headings name the cells) and holds no control.
 */
function PinnedNames({ slots, reference, scroller }: { slots: readonly CompareSlot[]; reference: CompareService; scroller: RefObject<HTMLDivElement | null> }) {
  const pin = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const outer = pin.current;
    const row = track.current;
    if (!box || !outer || !row) return;
    const header = outer.closest('.v3-ws')?.querySelector<HTMLElement>('.v3-ws-top') ?? null;
    const place = () => {
      const top = header?.offsetHeight ?? 0;
      outer.style.top = top + 'px';
      const head = box.querySelector('thead');
      outer.toggleAttribute('data-on', head !== null && head.getBoundingClientRect().bottom <= top + row.offsetHeight);
    };
    const follow = () => {
      row.style.transform = 'translateX(' + -box.scrollLeft + 'px)';
    };
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    if (header) sizes?.observe(header);
    sizes?.observe(box);
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    box.addEventListener('scroll', follow, { passive: true });
    place();
    follow();
    return () => {
      sizes?.disconnect();
      window.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
      box.removeEventListener('scroll', follow);
    };
  }, [scroller]);
  return (
    <div className="v3-cmp-pin" aria-hidden="true" ref={pin}>
      <div className="v3-cmp-pin-r">
        <div className="v3-cmp-pin-t" ref={track}>
          {slots.map((slot) => (
            <span key={slot.service.channelId} className="v3-cmp-time">
              {headName(slot.service, reference)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The under-600 layout (actions.css), where three or four services scroll the table sideways. */
const PHONE_MAX_WIDTH = 599;
const PHONE = `(max-width: ${PHONE_MAX_WIDTH}px)`;

/**
 * Phones only: a control compare was left from can take focus in a column scrolled out of sight (Back to
 * compare focuses it without scrolling, on a table that starts again at its first column). Its column is
 * brought into view sideways only; the page does not move. Focus from a press is left alone, so the table
 * never slides from under a finger before the click lands. The props go on the scroll box.
 */
function useColumnInView() {
  const pressed = useRef(false);
  // The control that still had focus when the window itself lost it.
  const kept = useRef<EventTarget | null>(null);
  const release = () => {
    pressed.current = false;
  };
  return {
    onPointerDown: () => {
      pressed.current = true;
    },
    onPointerCancel: release,
    onClick: release,
    onKeyDown: release,
    onBlur: (event: FocusEvent<HTMLDivElement>) => {
      kept.current = document.activeElement === event.target ? event.target : null;
    },
    onFocus: (event: FocusEvent<HTMLDivElement>) => {
      // Coming back to the window focuses that control again, wherever the reader has scrolled since.
      const returned = kept.current === event.target;
      kept.current = null;
      if (returned || pressed.current || !window.matchMedia?.(PHONE).matches) return;
      const column = event.target.closest('[data-cmp-return]')?.closest('th, td');
      if (!column) return;
      const box = event.currentTarget;
      const view = box.getBoundingClientRect();
      const { left, right } = column.getBoundingClientRect();
      if (left < view.left) box.scrollLeft += left - view.left;
      else if (right > view.right) box.scrollLeft += right - view.right;
    },
  };
}

/** "Not in 10AM": a service that does not have the activity, named as its toggle is. */
function notIn(cell: CompareCell, reference: CompareService): string {
  return 'Not in ' + compactName(cell.service, reference);
}

/** A service's cell when it has no such row here: named as not having it, or still being read. */
function Absent({ cell, reference }: { cell: Exclude<CompareCell, OkCell>; reference: CompareService }) {
  if (cell.status === 'missing') return <span className="v3-cmp-none">{notIn(cell, reference)}</span>;
  return cell.status === 'loading' ? <Skeleton /> : null;
}

/**
 * A section heading's set times, under its band and in the service columns (issue 255). Nothing when no
 * service has one and the heading has not moved.
 */
function SetTimes({ row, reference }: { row: CompareRow; reference: CompareService }) {
  const timed = row.present.some((cell) => cell.values.setTime);
  if (!timed && !row.present.some((cell) => cell.moved)) return null;
  return (
    <tr role="row" className="v3-cmp-when v3-cmp-secat">
      <td role="cell" className="v3-cmp-f v3-cmp-len" />
      {row.cells.map((cell) => {
        const setTime = cell.status === 'ok' && timed ? cell.values.setTime || 'No set time' : null;
        return (
          <td role="cell" key={cell.service.channelId} className="v3-cmp-at">
            {cell.status === 'ok' ? (
              <>
                {setTime && cell.differs.setTime ? (
                  <ins className="v3-cmp-n">
                    <VisuallyHidden>Differs: </VisuallyHidden>
                    {setTime}
                  </ins>
                ) : (
                  setTime
                )}
                {cell.moved ? <span className="v3-cmp-moved">{cell.moved}</span> : null}
              </>
            ) : (
              <Absent cell={cell} reference={reference} />
            )}
          </td>
        );
      })}
    </tr>
  );
}

/**
 * One activity: a band with its title and tag, then, in the same band and the table's own
 * columns, its length under the field labels and each service's start time (no Start row). Then a
 * row per field: a value the same everywhere is one cell across, a differing one has a cell per
 * service with the changed words highlighted (design AC23, Rico compare R4).
 */
function ActivityRows({
  row,
  n,
  reference,
  onOpen,
  here = false,
}: {
  row: CompareRow;
  n: number;
  reference: CompareService;
  onOpen: OpenService;
  /** Compare was left from this activity's time: its band is marked "You were here" (issue 330). */
  here?: boolean;
}) {
  const lines: Array<{ key: string; label: string }> = [];
  if (row.titleDiffers) lines.push({ key: 'title', label: 'Title' });
  for (const field of row.fields) {
    if (field.key === 'duration') {
      if (!row.same.duration) lines.push(field);
    } else if (row.present.some((cell) => filled(cell, field.key))) lines.push(field);
  }
  const allOk = row.cells.every((cell) => cell.status === 'ok');
  const ref = row.present[0];
  return (
    <>
      <tr role="row" className={cx('v3-cmp-band', row.heading && 'v3-cmp-sec')} data-here={here || undefined}>
        <th role="rowheader" colSpan={n + 1} scope="colgroup">
          <div>
            <span className="v3-cmp-tt">{row.title}</span>
            {here ? <span className="v3-cmp-here">You were here</span> : null}
            <Tags tags={row.tags} />
          </div>
        </th>
      </tr>
      {row.uncertain ? (
        <tr role="row" className={cx('v3-cmp-when', row.heading && 'v3-cmp-secnote')}>
          <td role="cell" colSpan={n + 1} className="v3-cmp-pairnote">
            <div className="v3-cmp-wide">Paired by its place in the order. The titles are only partly the same.</div>
          </td>
        </tr>
      ) : null}
      {row.heading ? (
        <SetTimes row={row} reference={reference} />
      ) : (
        <tr role="row" className="v3-cmp-when">
          <td role="cell" className="v3-cmp-f v3-cmp-len">
            {ref && row.same.duration ? (
              <>
                <VisuallyHidden>Length </VisuallyHidden>
                {tightDuration(ref.values.duration)}
              </>
            ) : null}
          </td>
          {row.cells.map((cell) => (
            <td role="cell" key={cell.service.channelId} className="v3-cmp-at">
              {cell.status === 'ok' ? (
                <>
                  <a
                    className="v3-cmp-at-a"
                    href={serviceHref(cell.service.channelId, cell.activityId)}
                    aria-label={`${cell.start}, open ${cell.title || 'this activity'} in ${compactName(cell.service, reference)}`}
                    data-cmp-return={timeKey(cell.service.channelId, cell.activityId)}
                    data-stays-on-page={cell.service.channelId === reference.channelId ? '' : undefined}
                    onClick={(event) =>
                      openInApp(event, () => onOpen(cell.service.channelId, cell.activityId, { control: timeKey(cell.service.channelId, cell.activityId), title: row.title }))
                    }
                  >
                    {cell.start}
                  </a>
                  {cell.moved ? <span className="v3-cmp-moved">{cell.moved}</span> : null}
                </>
              ) : (
                <Absent cell={cell} reference={reference} />
              )}
            </td>
          ))}
        </tr>
      )}
      {lines.map((line) => {
        const shared = allOk && row.cells.length > 1 && line.key !== 'title' && row.same[line.key];
        return (
          <tr role="row" key={line.key} className="v3-cmp-fr">
            <th role="rowheader" className="v3-cmp-f" scope="row">
              {line.label}
            </th>
            {shared ? (
              <td role="cell" className="v3-cmp-rt v3-cmp-one" colSpan={row.cells.length}>
                <div className="v3-cmp-wide">
                  <Val cell={row.present[0]} field={line.key} />
                </div>
              </td>
            ) : (
              row.cells.map((cell) => {
                const key = cell.service.channelId;
                if (cell.status === 'loading') {
                  return (
                    <td role="cell" key={key}>
                      <Skeleton />
                    </td>
                  );
                }
                if (cell.status === 'failed') return <td role="cell" key={key} className="v3-cmp-tfail" />;
                if (cell.status === 'missing') {
                  return (
                    <td role="cell" key={key} className="v3-cmp-none">
                      <span aria-hidden="true">—</span>
                      <VisuallyHidden>{notIn(cell, reference)}</VisuallyHidden>
                    </td>
                  );
                }
                if (line.key === 'title') {
                  const changed = Boolean(cell.titleDiff?.changed);
                  return (
                    <td role="cell" key={key} className={changed ? 'v3-cmp-d' : undefined}>
                      <b>{changed && cell.titleDiff ? <Diff d={cell.titleDiff} /> : cell.title}</b>
                    </td>
                  );
                }
                const changed = cell.differs[line.key];
                return (
                  <td role="cell" key={key} className={cx('v3-cmp-rt', changed && 'v3-cmp-d')}>
                    {filled(cell, line.key) ? <Val cell={cell} field={line.key} /> : <EmptyValue />}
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

export interface CompareTableProps {
  slots: readonly CompareSlot[];
  /** This service: the toggles and "Not in" name others against it. */
  self: CompareService;
  viewId: TeamViewId;
  songTitle: (songId: number) => string;
  /**
   * Opens a service: from its column heading, or at one activity from that activity's start time.
   * This service's own column leaves compare instead.
   */
  onOpen: OpenService;
  onRetry: (channelId: number) => void;
  /** The person plans services here: the column headings carry the Edit icon. */
  editable?: boolean;
  /** The activity, in one service, whose time compare was left from: its band says "You were here". */
  here?: { channelId: number; activityId: number } | null;
}

/**
 * Compare as one table (issue 303, Rico's compare R4): the whole run of every service in compare,
 * activity by activity in order, never filtered. Values are diffed word by word against the first
 * service that has the activity, and only what differs is highlighted. Read only.
 */
export function CompareTable({ slots: given, self: givenSelf, viewId, songTitle, onOpen, onRetry, editable = false, here = null }: CompareTableProps) {
  // A name that carries no time leaves the heading with nothing to tell 4PM from 10AM (#303): a service
  // that has read reports its own start clock, so use it.
  const slots = useMemo(() => given.map(withStartTime), [given]);
  const self = useMemo(() => slots.find((slot) => slot.service.channelId === givenSelf.channelId)?.service ?? givenSelf, [slots, givenSelf]);
  const comparison = useMemo(() => buildComparison(slots, viewId, songTitle), [slots, viewId, songTitle]);
  const n = slots.length;
  const total = comparison.rows.filter((row) => !row.heading).length;
  const differing = comparison.differCount;
  // Headings are not counted, but a set time that differs must not read as "No differences".
  const headingDiffers = comparison.rows.some((row) => row.heading && row.differs);
  const base = comparison.ready[0] ?? self;
  const baseName = compactTime(base.time);
  const loadingSlot = slots.find((slot) => slot.status === 'loading');
  const others = comparison.ready.slice(1);
  const scroller = useRef<HTMLDivElement>(null);
  const columnInView = useColumnInView();
  // The right that makes a service's times open the editor, in any column.
  const mayEdit = slots.some((slot) => slot.status === 'ready' && slot.plan.canEdit);

  let strip: ReactNode;
  if (comparison.ready.length < 2) {
    strip = loadingSlot ? <span>Reading {shortName(loadingSlot.service)}.</span> : <span>Nothing to compare yet.</span>;
  } else if (differing === 0 && !headingDiffers) {
    strip = (
      <span>
        <b>No differences.</b> These {comparison.ready.length} services match.
      </span>
    );
  } else {
    strip = (
      <>
        {differing === 0 ? (
          <span>
            <b>No activities differ.</b> Section headings do.
          </span>
        ) : (
          <span>
            <b>
              {differing} of {total}
            </b>{' '}
            activities differ from {baseName}
            <span className="v3-cmp-long">, or from the first service that has the activity</span>.
          </span>
        )}
        <span className="v3-cmp-key">
          <span className="v3-cmp-hlkey">Highlighted</span> = different {others.length === 1 ? 'in ' + compactName(others[0], base) : 'from ' + baseName}
        </span>
      </>
    );
  }

  return (
    <div className="v3-cmp-t" style={{ '--n': n } as CSSProperties}>
      <div className="v3-cmp-strip" role="status">
        {strip}
      </div>
      <PinnedNames slots={slots} reference={self} scroller={scroller} />
      <div className="v3-cmp-xs" ref={scroller} {...columnInView}>
        <table role="table" className="v3-cmp-tb">
          <colgroup>
            <col className="v3-cmp-f" />
            {slots.map((slot) => (
              <col key={slot.service.channelId} />
            ))}
          </colgroup>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" className="v3-cmp-f" scope="col">
                <VisuallyHidden>Field</VisuallyHidden>
              </th>
              {slots.map((slot) => (
                <th role="columnheader" key={slot.service.channelId} scope="col">
                  <Head
                    slot={slot}
                    reference={self}
                    editable={editable && (slot.status !== 'ready' || slot.plan.canEdit)}
                    onOpen={(control) => onOpen(slot.service.channelId, undefined, { control })}
                    onRetry={() => onRetry(slot.service.channelId)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {comparison.rows.map((row) => (
              <ActivityRows
                key={row.key}
                row={row}
                n={n}
                reference={self}
                onOpen={onOpen}
                here={here !== null && row.cells.some((cell) => cell.status === 'ok' && cell.service.channelId === here.channelId && cell.activityId === here.activityId)}
              />
            ))}
          </tbody>
        </table>
      </div>
      <p className="v3-cmp-end">{mayEdit ? 'To edit an activity, tap its start time.' : 'Read only. To change something, open that service.'}</p>
    </div>
  );
}
