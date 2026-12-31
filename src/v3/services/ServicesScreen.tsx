'use client';

import { leavingWithOverlay } from '@/v3/ui/overlayHistory';
import {
  ChevronRightIcon,
  BuildingOffice2Icon,
  ExclamationCircleIcon,
  LockClosedIcon,
  PlusIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { OfflineStrip } from '@/v3/roster/OfflineStrip';
import { PageHeader } from '@/v3/shell/PageHeader';
import { useShell, useShellLiveNavScope } from '@/v3/shell/ShellContext';
import { Button, DateTile, Dot, MiniLoading, Note, Streamed, cx, useSettled, type Streamable } from '@/v3/ui';
import { CampusMenu } from '@/v3/ui/campus-menu';
import { TemplatesSection } from '@/v3/templates/TemplatesSection';
import { TemplateFormDialog } from '@/v3/templates/TemplateDialogs';
import { templateHref } from '@/v3/templates/model';
import type { TemplateActions, TemplateCampusOptions } from '@/v3/templates/types';
import {
  CAMPUS_NAMES,
  dateTileParts,
  filterGroups,
  formatClock,
  formatEndTimes,
  serviceRowMeta,
  scheduleValue,
  serviceRowTitle,
  servicesSubLine,
  type ServiceRowView,
} from './model';
import { ARCHIVED_CHIP, filterChips, filterRows, pillFinder } from './filter';
import { FilterPill } from './filter/FilterPill';
import { FilterLine, FilterLineWaiting, filterEmptyMessage, onFilterAddress, useFilterAddress } from './filter/FilterLine';
import { NewServiceSheet, defaultStartFrom, type NewServiceSheetProps } from './NewServiceSheet';
import { takeNewServiceAddress } from './newServiceAddress';
import type { ScreenEvents } from '@/v3/events/types';
import { knownRunsheets } from '@/v3/batch/model';
import { groupEventCards, type EventCard } from '@/lib/v3/services/eventCards';
import type { ServiceActions, ServicesListData, ServicesTemplates } from './types';
import { useOnline } from './useOnline';
import { AwaitingRow } from './awaiting/AwaitingRow';
import { EarlierRunsheet } from './awaiting/EarlierRunsheet';
import { AwaitingToggle, useAwaitingShown } from './awaiting/AwaitingToggle';
import { StartGlobalRunsheet, StartWaiting } from './awaiting/StartRunsheet';
import { GlobalList, type GlobalListProps } from './global/GlobalList';
import { GLOBAL_SEARCH_LABEL, GLOBAL_SUB_LINE, type GlobalListData } from './global/model';
import type { GlobalActions } from './global/types';
import { onCampusClock } from './globalRow/campusClock';
import { GlobalServiceRow } from './globalRow/GlobalServiceRow';

export interface ServicesScreenProps {
  /** The list, or the read still in flight: the page bar shows at once and the list streams in. */
  data: Streamable<ServicesListData>;
  /**
   * The templates, read apart from the list because they are the slow half. Omit it to use the
   * templates on `data` (fixtures, tests).
   */
  templates?: Streamable<ServicesTemplates>;
  serviceActions: ServiceActions;
  templateActions: TemplateActions;
  /** Fixtures: open with a sheet showing. */
  initialSheet?: 'newService' | 'newTemplate' | null;
  /** Fixtures: extra New service sheet state (entries, errors, alert, loaded schedules). */
  sheetProps?: Partial<NewServiceSheetProps>;
  /** Clock for date defaults and "updated" labels; fixtures pin it. */
  now?: Date;
  /** #149 event entries (Special event, Suggest an event, pending suggestions), from the page client. Fixtures omit it. */
  events?: ScreenEvents | null;
  /** Fixtures: force the connection state; otherwise the browser's. */
  online?: boolean;
  /**
   * Services → Global (#286). Set only for a person with Global access: the campus menu then gets a
   * Global entry and the list below it. Absent, the screen is the campus Services screen unchanged.
   */
  global?: GlobalServices | null;
  /** Whether this device lists events without a runsheet (awaiting/preference.ts). Shown when not given. */
  awaitingShown?: boolean;
}

export interface GlobalServices {
  /** The Global events, or the read still in flight (the page streams it apart from the campus list). */
  data: Streamable<GlobalListData>;
  actions: GlobalActions;
  /** Open on Global instead of the home campus. */
  initialGlobal?: boolean;
  /** Fixtures: clock, open sheet and sheet state for the Global list. */
  listProps?: Pick<GlobalListProps, 'now' | 'initialSheet' | 'sheetProps' | 'focusCreate'>;
}

/**
 * Services (SPEC section 6, M12, D04, D19): the one filter line (issue 543 B), a campus switcher for
 * people with several campuses, and Today, This week and Later groups with row flags. Planners also
 * get New service, the Archived chip and Templates; nobody else sees those controls.
 */
export function ServicesScreen(props: ServicesScreenProps) {
  const online = useOnline(props.online);
  return (
    <Streamed value={props.data} fallback={<ServicesPending online={online} />}>
      {(data) => <ServicesLoaded {...props} data={data} online={online} />}
    </Streamed>
  );
}

/** The page bar with its campus line, and one loading line where the list will be. */
function ServicesPending({ online }: { online: boolean }) {
  const campus = useShell()?.user.campus;
  return (
    <>
      {online ? null : <OfflineStrip />}
      <PageHeader title="Services" sub={campus ? `${campus} campus` : undefined} />
      <div className="v3-page v3-svcs">
        <FilterLineWaiting />
        <MiniLoading label="Loading services" rows={6} />
      </div>
    </>
  );
}

/** Global while its events are read: the filter line keeps its place, as it does for the campus list. */
function GlobalPending() {
  return (
    <>
      <FilterLineWaiting label={GLOBAL_SEARCH_LABEL} />
      <MiniLoading label="Loading Global events" rows={6} />
    </>
  );
}

function ServicesLoaded({
  data,
  templates: streamedTemplates,
  serviceActions,
  templateActions,
  initialSheet = null,
  sheetProps,
  now,
  events = null,
  online,
  global = null,
  awaitingShown = true,
}: Omit<ServicesScreenProps, 'data' | 'online'> & { data: ServicesListData; online: boolean }) {
  const router = useRouter();
  const inline = useMemo(() => ({ templates: data.templates ?? [], templatesError: data.templatesError }), [data.templates, data.templatesError]);
  const templates = streamedTemplates ?? inline;
  const templatesReady = useSettled(templates);
  const searchId = useId();
  const [campus, setCampus] = useState<RunsheetCampusCode | null>(data.initialCampus ?? data.campuses[0] ?? null);
  const [filter, setFilter] = useFilterAddress();
  const [sheet, setSheet] = useState(initialSheet);
  const [showAwaiting, setShowAwaiting] = useAwaitingShown(awaitingShown);
  /** The event whose runsheet is being started from its row. */
  const [starting, setStarting] = useState<ServiceRowView | null>(null);
  /** An event that may have been moved, whose earlier runsheet is named before anything is started. */
  const [asking, setAsking] = useState<ServiceRowView | null>(null);
  // A person with Global access and no campus list has nothing else to open on.
  const [inGlobal, setInGlobal] = useState(Boolean(global && (global.initialGlobal || !campus)));

  useShellLiveNavScope('/services', campus);
  const multiCampus = data.campuses.length > 1;
  // Choose the campus rows first so chips and filtering never leak across campuses.
  const everyGroup = useMemo(() => filterGroups(onCampusClock(data.groups, campus, now, data.awaiting), campus), [data.groups, data.awaiting, campus, now]);
  const awaitingCount = useMemo(() => everyGroup.reduce((n, group) => n + group.services.filter((row) => row.awaiting).length, 0), [everyGroup]);
  const campusGroups = useMemo(
    () =>
      showAwaiting
        ? everyGroup
        : everyGroup
            .map((group) => ({ ...group, services: group.services.filter((row) => !row.awaiting) }))
            .filter((group) => group.services.length > 0),
    [everyGroup, showAwaiting],
  );
  const campusRows = useMemo(() => campusGroups.flatMap((group) => group.services), [campusGroups]);
  const chips = useMemo(() => filterChips(campusRows), [campusRows]);
  const pillOf = useMemo(() => pillFinder(campusRows, chips), [campusRows, chips]);
  const archived = data.canPlan && filter.show === ARCHIVED_CHIP;
  const activeChip = archived ? null : chips.find((chip) => chip.key === filter.show) ?? null;
  const filtering = Boolean(activeChip || filter.q.trim() || archived);
  const groups = useMemo(
    () => filterRows(campusGroups, activeChip, archived, filter.q),
    [campusGroups, activeChip, archived, filter.q],
  );
  const templateCampuses: TemplateCampusOptions[] = data.planning.map((p) => ({ campus: p.campus, types: p.types }));
  const canCreate = data.canPlan && data.planning.length > 0;
  // As the button is: once the templates are read. Someone who may not plan sees the list.
  const listRead = templatesReady && !data.error;
  useEffect(() => {
    if (!listRead) return;
    const open = () => {
      if (takeNewServiceAddress() && canCreate) setSheet('newService');
    };
    open();
    // The router can bring the question to a list that is already open.
    return onFilterAddress(open);
  }, [listRead, canCreate]);
  const known = useMemo(() => knownRunsheets(data.groups), [data.groups]);
  /** What pressing an event without a runsheet does, or undefined when this person may not start it. */
  const starts = (row: ServiceRowView) => {
    const { awaiting } = row;
    if (!awaiting || !row.canEdit) return undefined;
    const offered =
      awaiting.kind === 'global'
        ? Boolean(global)
        : canCreate && data.planning.some((p) => p.campus === row.campus && p.types.includes(awaiting.type));
    return offered ? () => (awaiting.earlier?.length ? setAsking(row) : setStarting(row)) : undefined;
  };
  const eventUi = events?.ui;
  const perms = events?.permissions;
  const hasActions = canCreate || Boolean(perms && (perms.canCreateEvent || perms.suggestCampuses.length > 0));

  // The second line (SPEC 14.21 T3). With several campuses it counts what the chosen one lists, as
  // the list does (archived are not counted, nor is an event with no runsheet, which cannot be opened). Loading, empty and error keep the campus line.
  const openable = useMemo(
    () => campusGroups.filter((g) => g.key !== 'archived').reduce((n, g) => n + g.services.filter((row) => !row.awaiting).length, 0),
    [campusGroups],
  );
  const sub = inGlobal ? GLOBAL_SUB_LINE : servicesSubLine({ campus, multiCampus, openable, error: Boolean(data.error) });

  const campusAction =
    (multiCampus || global) && (campus || global) ? (
      <CampusMenu
        campuses={data.campuses}
        value={campus}
        onChange={(c) => {
          setCampus(c);
          setInGlobal(false);
        }}
        names={CAMPUS_NAMES}
        global={global ? { selected: inGlobal, onSelect: () => setInGlobal(true) } : undefined}
      />
    ) : campus && data.canPlan ? (
      <span className="v3-campus-label">
        <BuildingOffice2Icon aria-hidden="true" className="v3-ic" />
        {CAMPUS_NAMES[campus]}
      </span>
    ) : null;

  // The strip belongs under the page bar; the shell orders it there (page bar slot, shell.css).
  const header = (
    <>
      {online ? null : <OfflineStrip />}
      <PageHeader title="Services" sub={sub} actions={campusAction} />
    </>
  );

  if (inGlobal && global) {
    return (
      <>
        {header}
        <div className="v3-page v3-svcs">
          <Streamed value={global.data} fallback={<GlobalPending />}>
            {(globalData) => <GlobalList data={globalData} actions={global.actions} now={now} {...global.listProps} />}
          </Streamed>
        </div>
      </>
    );
  }

  if (data.error) {
    return (
      <>
        {header}
        <div className="v3-page v3-svcs">
          <div className="v3-svcs-err" role="alert">
            <Note tone="bad">
              <span>{data.error}</span>
            </Note>
            <Button onClick={() => router.refresh()}>Try again</Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="v3-page v3-svcs">
        <div className="v3-svcs-tools">
          <FilterLine value={filter} onChange={setFilter} chips={chips} archived={data.canPlan} />
          {hasActions ? (
            <div className="v3-svcs-acts">
              {canCreate ? (
                <Button
                  variant="primary"
                  className="v3-svcs-new"
                  icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
                  disabled={!templatesReady}
                  onClick={() => setSheet('newService')}
                >
                  New service
                </Button>
              ) : null}
              {eventUi && perms ? (
                <>
                  <eventUi.SpecialEventEntry permissions={perms} />
                  <eventUi.SuggestEventEntry permissions={perms} />
                </>
              ) : null}
            </div>
          ) : null}
          {awaitingCount > 0 && !archived ? <AwaitingToggle shown={showAwaiting} count={awaitingCount} onChange={setShowAwaiting} /> : null}
        </div>
        {data.canPlan && data.planningError ? (
          <div role="alert">
            <Note tone="bad">
              <span>{data.planningError}</span>
            </Note>
          </div>
        ) : null}
        {eventUi && perms ? <eventUi.PendingSuggestionsPanel permissions={perms} campus={campus} /> : null}

        {groups.length === 0 ? (
          <div className="v3-svcs-empty">
            {filtering ? (
              <>
                <p className="v3-b">{filterEmptyMessage(activeChip, archived, filter.q)}</p>
                <Button variant="quiet" className="v3-fl-clear" onClick={() => setFilter({ show: '', q: '' })}>
                  Clear filter
                </Button>
              </>
            ) : (
              <>
                <p className="v3-b">No upcoming services{campus ? ` for ${CAMPUS_NAMES[campus]}` : ''}.</p>
                <p className="v3-small v3-muted">
                  {canCreate ? 'New service plans one from a Rock schedule.' : 'Services you can view appear here.'}
                </p>
              </>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.key} className="v3-svcs-grp" aria-labelledby={`${searchId}-${group.key}`}>
              <h2 id={`${searchId}-${group.key}`} className="v3-svcs-grp-h">
                {group.label}
              </h2>
              <ul className="v3-list">
                {groupEventCards(group.services).map((entry) =>
                  entry.kind !== 'row' ? (
                    <ServiceEventCard key={entry.key} card={entry} pill={<FilterPill chip={pillOf(entry.sessions[0])} />} today={group.key === 'today' && !entry.sessions[0].fromYesterday} />
                  ) : entry.row.awaiting ? (
                    // One schedule gives one row for a title, which holds the date and the time.
                    <AwaitingRow
                      key={`${entry.row.awaiting.scheduleId}|${entry.row.title}`}
                      row={entry.row}
                      today={group.key === 'today'}
                      pill={<FilterPill chip={pillOf(entry.row)} />}
                      flags={<RowFlags row={entry.row} />}
                      onCreate={starts(entry.row)}
                    />
                  ) : entry.row.global ? (
                    <GlobalServiceRow
                      key={entry.row.id}
                      row={entry.row}
                      today={group.key === 'today' && !entry.row.fromYesterday}
                      pill={<FilterPill chip={pillOf(entry.row)} />}
                      flags={<RowFlags row={entry.row} />}
                    />
                  ) : (
                    <ServiceListRow key={entry.row.id} row={entry.row} today={group.key === 'today' && !entry.row.fromYesterday} pill={<FilterPill chip={pillOf(entry.row)} />} />
                  ),
                )}
              </ul>
            </section>
          ))
        )}

        {data.canPlan ? (
          <Streamed value={templates} fallback={<TemplatesLoading />}>
            {(t) => (
              <TemplatesSection
                campus={campus}
                templates={t.templates}
                error={t.templatesError}
                onNew={canCreate ? () => setSheet('newTemplate') : undefined}
                currentYear={(now ?? new Date()).getFullYear()}
              />
            )}
          </Streamed>
        ) : null}
      </div>

      {asking ? (
        <EarlierRunsheet
          row={asking}
          onNew={() => {
            setStarting(asking);
            setAsking(null);
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {starting?.awaiting?.kind === 'global' && global ? (
        <StartGlobalRunsheet
          row={starting}
          data={global.data}
          actions={global.actions}
          now={now}
          onClose={() => setStarting(null)}
          sheetProps={global.listProps?.sheetProps}
        />
      ) : null}
      {starting?.awaiting?.kind === 'campus' && starting.campus && starting.date ? (
        <StartCampusService
          awaiting={starting.awaiting}
          campus={starting.campus}
          date={starting.date}
          templates={templates}
          onClose={() => setStarting(null)}
          sheet={{ planning: data.planning, actions: serviceActions, now, knownRunsheets: known, ...sheetProps }}
        />
      ) : null}
      {canCreate ? (
        <Streamed value={templates} fallback={null}>
          {(t) => (
            <>
              <NewServiceSheet
                open={sheet === 'newService'}
                onClose={() => setSheet(null)}
                planning={data.planning}
                templates={t.templates}
                initialCampus={campus}
                actions={serviceActions}
                now={now}
                knownRunsheets={known}
                {...sheetProps}
              />
              <TemplateFormDialog
                open={sheet === 'newTemplate'}
                mode="new"
                onClose={() => setSheet(null)}
                campuses={templateCampuses}
                initialCampus={campus}
                templates={t.templates}
                serviceSources={data.serviceSources}
                actions={templateActions}
                onSaved={(template) => {
                  leavingWithOverlay();
                  router.push(templateHref(template.id));
                }}
              />
            </>
          )}
        </Streamed>
      ) : null}
    </>
  );
}

/** The New service sheet, filled in with the event whose row was pressed. */
function StartCampusService({
  awaiting: { scheduleId, type },
  campus,
  date,
  templates,
  onClose,
  sheet,
}: {
  awaiting: Extract<NonNullable<ServiceRowView['awaiting']>, { kind: 'campus' }>;
  campus: RunsheetCampusCode;
  date: string;
  templates: Streamable<ServicesTemplates>;
  onClose: () => void;
  sheet: Pick<NewServiceSheetProps, 'planning' | 'actions' | 'now' | 'knownRunsheets'>;
}) {
  return (
    <Streamed value={templates} fallback={<StartWaiting title="New service" onClose={onClose} />}>
      {(t) => (
        <NewServiceSheet
          open
          onClose={onClose}
          templates={t.templates}
          initialCampus={campus}
          initialForm={{ campus, type, date, schedule: scheduleValue(scheduleId), startFrom: defaultStartFrom(t.templates, campus, type) }}
          {...sheet}
        />
      )}
    </Streamed>
  );
}

/** Templates heading kept on screen while their counts are read. */
function TemplatesLoading() {
  const headingId = useId();
  return (
    <section className="v3-tpl" aria-labelledby={headingId}>
      <div className="v3-tpl-h">
        <h2 id={headingId}>Templates</h2>
      </div>
      <MiniLoading label="Loading templates" rows={3} />
    </section>
  );
}

/** The flags of one runsheet: you serve, changed, key roles unfilled, team only. */
function RowFlags({ row }: { row: ServiceRowView }) {
  const { youServe, changed, keyRolesUnfilled, teamOnly } = row.flags;
  if (!(youServe || changed || keyRolesUnfilled || teamOnly)) return null;
  return (
    <span className="v3-flags">
      {youServe ? (
        <span className="v3-flag">
          <UserIcon aria-hidden="true" className="v3-ic-s" />
          {row.youServeRole ? `You serve: ${row.youServeRole}` : 'You serve'}
        </span>
      ) : null}
      {changed ? (
        <span className="v3-flag v3-flag-chg">
          <Dot />
          {row.changedLabel ?? 'Changed'}
        </span>
      ) : null}
      {keyRolesUnfilled ? (
        <span className="v3-flag v3-flag-warn">
          <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
          {row.keyRolesLabel ?? 'Key roles unfilled'}
        </span>
      ) : null}
      {teamOnly ? (
        <span className="v3-flag">
          <LockClosedIcon aria-hidden="true" className="v3-ic-s" />
          {teamOnly} team only
        </span>
      ) : null}
    </span>
  );
}

/** One service: date tile, title, meta line and flags; opens the service workspace. */
export function ServiceListRow({ row, today, pill }: { row: ServiceRowView; today: boolean; pill?: ReactNode }) {
  const tile = dateTileParts(row.date, today);
  return (
    <li>
      <Link href={`/services/${row.id}`} className="v3-lrow">
        <span className={cx('v3-svc-dt', today && 'v3-svc-dt-today')}>
          {tile ? <DateTile weekday={tile.weekday} day={tile.day} month={tile.month} label={tile.label} /> : null}
        </span>
        <span className="v3-lrow-main">
          <span className="v3-row-t">{serviceRowTitle(row)}</span>
          <span className="v3-row-m">
            {pill}
            {serviceRowMeta(row)}
          </span>
          <RowFlags row={row} />
        </span>
        <ChevronRightIcon aria-hidden="true" className="v3-ic v3-lrow-chev" />
      </Link>
    </li>
  );
}

/**
 * One explicitly created special event: date tile and name once, then each session's time as its
 * own link to that session, with that session's flags.
 */
export function ServiceEventCard({ card, today, pill }: { card: EventCard<ServiceRowView>; today: boolean; pill?: ReactNode }) {
  const first = card.sessions[0];
  const tile = dateTileParts(card.date, today);
  const name = first.name || first.title;
  return (
    <li className="v3-evt">
      <div className="v3-evt-row">
        <span className={cx('v3-svc-dt', today && 'v3-svc-dt-today')}>
          {tile ? <DateTile weekday={tile.weekday} day={tile.day} month={tile.month} label={tile.label} /> : null}
        </span>
        <span className="v3-lrow-main">
          <span className="v3-row-t">{name}</span>
          <span className="v3-row-m">
            {pill}
            {serviceRowMeta({ ...first, meta: undefined })}
          </span>
          <ul className="v3-evt-sessions">
            {card.sessions.map((row) => (
              <li key={row.id}>
                <Link href={`/services/${row.id}`} className="v3-evt-link">
                  <span className="v3-lrow-main">
                    <span className="v3-evt-time">
                      <span className="v3-vh">{name}, </span>
                      {formatClock(row.time) || 'Session'}
                    </span>
                    {row.meta ? <span className="v3-row-m">{formatEndTimes(row.meta)}</span> : null}
                    <RowFlags row={row} />
                  </span>
                  <ChevronRightIcon aria-hidden="true" className="v3-ic v3-lrow-chev" />
                </Link>
              </li>
            ))}
          </ul>
        </span>
      </div>
    </li>
  );
}
