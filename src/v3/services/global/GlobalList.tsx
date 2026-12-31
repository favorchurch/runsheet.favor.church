'use client';

import { ChevronRightIcon, ClockIcon, PlusIcon, UserIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Button, DateTile, Note, cx } from '@/v3/ui';
import { dateTileParts } from '../model';
import { NoRunsheetMark } from '../awaiting/NoRunsheetMark';
import { filterChips, filterRows, pillFinder } from '../filter';
import { FilterPill } from '../filter/FilterPill';
import { FilterLine, filterEmptyMessage, useFilterAddress } from '../filter/FilterLine';
import {
  GLOBAL_EMPTY_EDITOR,
  GLOBAL_EMPTY_TITLE,
  GLOBAL_EMPTY_VIEWER,
  GLOBAL_SEARCH_LABEL,
  awaitingRunsheet,
  groupGlobalRows,
  globalRowMeta,
  globalRowTitle,
  manilaClockLine,
  toGlobalRow,
  type GlobalListData,
  type GlobalRowView,
} from './model';
import { NewGlobalRunsheetSheet, type NewGlobalRunsheetSheetProps } from './NewGlobalRunsheetSheet';
import type { GlobalActions } from './types';

export interface GlobalListProps {
  data: GlobalListData;
  actions: GlobalActions;
  /** Clock for the groups; fixtures pin it. */
  now?: Date;
  /** Fixtures: open with the sheet showing, for one event (its key) or from New service. */
  initialSheet?: { eventKey: string | null } | null;
  /** Fixtures: extra sheet state (busy, alert, already created, entries). */
  sheetProps?: Partial<NewGlobalRunsheetSheetProps>;
  /** Fixtures: focus the first create row, as a keyboard user would. */
  focusCreate?: boolean;
}

/**
 * The Global half of Services (R2 to R4, R12): events shared by every campus, in the viewer's own
 * time. The filter line is the only filter; editors get Create runsheet on an event without a runsheet and
 * New service while at least one lacks one.
 */
export function GlobalList({ data, actions, now, initialSheet = null, sheetProps, focusCreate }: GlobalListProps) {
  const router = useRouter();
  const searchId = useId();
  const [filter, setFilter] = useFilterAddress();
  const [sheet, setSheet] = useState(initialSheet);
  const [loadedAt] = useState(() => new Date());
  const clock = now ?? loadedAt;

  const open = useMemo(() => groupGlobalRows(data.events, data.viewerZone, clock), [data.events, data.viewerZone, clock]);
  const everyRow = useMemo(() => open.flatMap((g) => g.rows), [open]);
  const chips = useMemo(() => filterChips(everyRow), [everyRow]);
  const pillOf = useMemo(() => pillFinder(everyRow, chips), [everyRow, chips]);
  const activeChip = chips.find((chip) => chip.key === filter.show) ?? null;
  const groups = useMemo(() => filterRows(open, activeChip, false, filter.q), [open, activeChip, filter.q]);
  const choices = useMemo(
    () =>
      awaitingRunsheet(data.events)
        .map((e) => toGlobalRow(e, data.viewerZone, clock))
        .filter((row): row is GlobalRowView => row !== null && row.group !== 'archived'),
    [data.events, data.viewerZone, clock],
  );
  const sheetEvent = sheet?.eventKey ? everyRow.find((row) => row.key === sheet.eventKey) ?? null : null;
  const canNew = data.canCreate && choices.length > 0;
  const firstCreate = focusCreate ? everyRow.find((row) => row.runsheetId === null)?.key : undefined;

  if (data.error) {
    return (
      <div className="v3-svcs-err" role="alert">
        <Note tone="bad">
          <span>{data.error}</span>
        </Note>
        <Button onClick={() => router.refresh()}>Try again</Button>
      </div>
    );
  }

  return (
    <>
      <div className={cx('v3-svcs-tools', 'v3-gl-tools', canNew && 'v3-gl-tools-new')}>
        <FilterLine value={filter} onChange={setFilter} chips={chips} label={GLOBAL_SEARCH_LABEL} />
        {canNew ? (
          <div className="v3-svcs-acts">
            <Button
              variant="primary"
              className="v3-svcs-new"
              icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
              onClick={() => setSheet({ eventKey: null })}
            >
              New service
            </Button>
          </div>
        ) : null}
      </div>

      {everyRow.length === 0 ? (
        <div className="v3-svcs-empty">
          <p className="v3-b">{GLOBAL_EMPTY_TITLE}</p>
          <p className="v3-small v3-muted">{data.canCreate ? GLOBAL_EMPTY_EDITOR : GLOBAL_EMPTY_VIEWER}</p>
        </div>
      ) : groups.length === 0 ? (
        <div className="v3-svcs-empty">
          <p className="v3-b">{filterEmptyMessage(activeChip, false, filter.q, 'Global events')}</p>
          <Button variant="quiet" className="v3-fl-clear" onClick={() => setFilter({ show: '', q: '' })}>
            Clear filter
          </Button>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.key} className="v3-svcs-grp" aria-labelledby={`${searchId}-${group.key}`}>
            <h2 id={`${searchId}-${group.key}`} className="v3-svcs-grp-h">
              {group.label}
            </h2>
            <ul className="v3-list">
              {group.rows.map((row) => (
                <GlobalListRow
                  key={row.key}
                  row={row}
                  today={group.key === 'today'}
                  pill={<FilterPill chip={pillOf(row)} />}
                  canCreate={data.canCreate}
                  autoFocus={row.key === firstCreate}
                  onCreate={() => setSheet({ eventKey: row.key })}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      {sheet ? (
        <NewGlobalRunsheetSheet
          open
          onClose={() => setSheet(null)}
          event={sheetEvent}
          choices={choices}
          templates={data.templates}
          viewerZone={data.viewerZone}
          actions={actions}
          onTaken={() => router.refresh()}
          {...sheetProps}
        />
      ) : null}
    </>
  );
}

/** One Global event. With a runsheet it is a link; without, a row that is itself the create button for editors (R3, R4). */
export function GlobalListRow({
  row,
  today,
  pill,
  canCreate,
  onCreate,
  autoFocus,
}: {
  row: GlobalRowView;
  today: boolean;
  pill?: ReactNode;
  canCreate: boolean;
  onCreate: () => void;
  autoFocus?: boolean;
}) {
  const tile = dateTileParts(row.date, today);
  const dateTile = (
    <span className={cx('v3-svc-dt', today && 'v3-svc-dt-today')}>
      {tile ? <DateTile weekday={tile.weekday} day={tile.day} month={tile.month} label={tile.label} /> : null}
    </span>
  );
  const flags =
    row.away || row.youServe ? (
      <span className="v3-flags">
        {row.away ? (
          <span className="v3-flag v3-gl-mnl">
            <ClockIcon aria-hidden="true" className="v3-ic-s" />
            {manilaClockLine(row)}
          </span>
        ) : null}
        {row.youServe ? (
          <span className="v3-flag">
            <UserIcon aria-hidden="true" className="v3-ic-s" />
            {row.youServeRole ? `You serve: ${row.youServeRole}` : 'You serve'}
          </span>
        ) : null}
      </span>
    ) : null;
  const main = (
    <span className="v3-lrow-main">
      <span className="v3-row-t">{globalRowTitle(row)}</span>
      <span className="v3-row-m">
        {pill}
        {row.runsheetId === null ? <NoRunsheetMark /> : globalRowMeta(row)}
      </span>
      {flags}
    </span>
  );

  if (row.runsheetId !== null) {
    return (
      <li>
        <Link href={`/services/${row.runsheetId}`} className="v3-lrow">
          {dateTile}
          {main}
          <ChevronRightIcon aria-hidden="true" className="v3-ic v3-lrow-chev" />
        </Link>
      </li>
    );
  }
  if (!canCreate) {
    return (
      <li>
        <div className="v3-lrow v3-gl-row">
          {dateTile}
          {main}
        </div>
      </li>
    );
  }
  // An editor's row is the create button: the plus sits at the right edge, no label, phone and desktop alike.
  return (
    <li>
      <button
        type="button"
        className="v3-lrow v3-gl-row v3-gl-row-btn"
        aria-label={`Create runsheet for ${row.name}`}
        autoFocus={autoFocus}
        onClick={onCreate}
      >
        {dateTile}
        {main}
        <PlusIcon aria-hidden="true" className="v3-ic v3-lrow-chev" />
      </button>
    </li>
  );
}
