import {
  FALLBACK_RUNSHEET_COLUMNS,
  isPersonColumn,
  readRunsheetCellValue,
  RESERVED_RUNSHEET_COLUMN_KEYS,
  ROCK_PERSON_FIELD_TYPE_ID,
} from '@/constants/runsheetColumns';
import {
  computePlatformRoles,
  getVitalRoleValue,
  parsePeopleString,
  VITAL_ROLES,
  type RosterRockSource,
} from '@/lib/eventTeamRoster';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import {
  extractChannelTime,
  extractChannelTitleDisplay,
  formatChannelDateDisplay,
} from '@/lib/runsheetDate';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import {
  formatDurationToHMS,
  formatMinutesToTimeWithSeconds,
  parseStartTimeFromRunsheetName,
  parseTimeToMinutes,
} from '@/lib/runsheetTime';
import type {
  DynamicAttributeColumn,
  RunsheetColumnMetadata,
  RunsheetDetails,
  RunsheetItemRow,
} from '@/types/Runsheet';
import { classicTimes, setTimeText } from '@/v3/sections/read/classicTimes';
import { sanitizeTextForFont } from './fontCoverage';
import { isRunsheetPersonColumn, scrubPersonValue } from './personScrubber';
import { runsheetRichTextToPlainText } from './richTextPlain';

export interface RunsheetExportColumn {
  key: string;
  name: string;
  isPersonColumn: boolean;
  width?: number;
}

export interface RunsheetExportRow {
  id: number | string;
  order: number;
  title: string;
  activityTitle: string;
  start: string;
  duration: string;
  values: Record<string, string>;
  /** Set on a section heading, which has no start or duration. `setTime` is '' when it has none. */
  section?: { setTime: string };
}

export interface RunsheetExportRosterEntry {
  label: string;
  value: string;
}

export interface RunsheetExportRoster {
  serviceRoles: RunsheetExportRosterEntry[];
  platformRoles: RunsheetExportRosterEntry[];
}

/** Rock roster input for the export, shaped like `RockRosterAssignmentsResult`. */
export interface RunsheetExportRosterInput {
  success: boolean;
  rockManaged: boolean;
  linked: boolean;
  roles: { roleTitle: string; people: { name: string }[] }[];
}

export interface RunsheetExportOptions {
  /** Rock roster for this runsheet; `null`/absent falls back to the stored `Roster:` rows. */
  roster?: RunsheetExportRosterInput | null;
}

export interface RunsheetExportModel {
  channelId: number;
  name: string;
  title: string;
  date: string;
  time: string;
  campus: string | null;
  subtitle: string;
  scope: string;
  startTime: string;
  totalDuration: string;
  columns: RunsheetExportColumn[];
  rows: RunsheetExportRow[];
  /** Event Team Roster, mirroring the app's roster card; `null` when the card is hidden. */
  roster: RunsheetExportRoster | null;
}

/**
 * Computes dynamic column list and order, mirroring RunsheetTableEditor.
 * - Filters out reserved columns (ACTIVITYTITLE, TITLE)
 * - Leaves preacher notes out for everyone: a PDF is passed on.
 * - If columnMetadata.order is provided, stored order wins, and unlisted keys go last.
 * - Without a stored order, the editor's default rule applies: person/platform column
 *   is moved ahead of the description/detail column if it appears after it.
 */
export function computeDynamicColumns(
  columns?: DynamicAttributeColumn[],
  columnMetadata?: RunsheetColumnMetadata,
): DynamicAttributeColumn[] {
  const list = columns && columns.length > 0 ? columns : FALLBACK_RUNSHEET_COLUMNS;
  const filtered = list.filter(
    (col) =>
      !RESERVED_RUNSHEET_COLUMN_KEYS.includes(col.key) &&
      !isRestrictedPreacherNoteField(col.key) &&
      !isRestrictedPreacherNoteField(col.name),
  );

  if (columnMetadata?.order && columnMetadata.order.length > 0) {
    const orderMap = new Map<string, number>();
    columnMetadata.order.forEach((key, idx) => orderMap.set(key, idx));

    return [...filtered].sort((a, b) => {
      const orderA = orderMap.has(a.key) ? orderMap.get(a.key)! : Number.MAX_SAFE_INTEGER;
      const orderB = orderMap.has(b.key) ? orderMap.get(b.key)! : Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return 0;
    });
  }

  const isPlatformCol = (col: DynamicAttributeColumn) => {
    const k = col.key.toUpperCase();
    const n = col.name.toLowerCase();
    return k === 'PLATFORM' || k === 'ANCHORPREACHER' || n.includes('platform') || isPersonColumn(col);
  };

  const isDescriptionCol = (col: DynamicAttributeColumn) => {
    const k = col.key.toUpperCase();
    const n = col.name.toLowerCase();
    return k === 'DESCRIPTION' || k === 'DETIAL' || n.includes('description') || n.includes('detail');
  };

  const platformIdx = filtered.findIndex(isPlatformCol);
  const descIdx = filtered.findIndex(isDescriptionCol);

  if (platformIdx !== -1 && descIdx !== -1 && platformIdx > descIdx) {
    const result = [...filtered];
    const [platformCol] = result.splice(platformIdx, 1);
    result.splice(descIdx, 0, platformCol);
    return result;
  }

  return filtered;
}

/**
 * Builds the pure, serializable runsheet export model from raw RunsheetDetails.
 *
 * Rules:
 * - Excludes rows whose title starts with 'Roster:' and isDeleted rows.
 * - Sorts items by order.
 * - Seeds the clock from details.startTime, falling back to parseStartTimeFromRunsheetName(details.name).
 * - Gives zero-duration rows the parent segment's start time (editor's sub-item rule).
 * - A section heading carries its set time instead of a start and duration (classicTimes).
 * - Fixed Start, Duration, Activity Title columns followed by dynamic columns.
 * - Converts rich text HTML to readable plain text with lists and cell URLs.
 * - Only person-sourced columns are scrubbed for IDs/GUIDs/emails; authored free text renders verbatim.
 * - Text is deterministically sanitized against unsupported font glyphs.
 */
export function buildRunsheetExportModel(
  details: RunsheetDetails,
  options: RunsheetExportOptions = {},
): RunsheetExportModel {
  const dynamicCols = computeDynamicColumns(details.columns, details.columnMetadata);

  const columns: RunsheetExportColumn[] = [
    { key: 'start', name: 'Start', isPersonColumn: false },
    { key: 'duration', name: 'Duration', isPersonColumn: false },
    { key: 'activityTitle', name: 'Activity Title', isPersonColumn: false },
    ...dynamicCols.map((col) => ({
      key: col.key,
      name: col.name,
      isPersonColumn: isRunsheetPersonColumn(col),
      width: col.width,
    })),
  ];

  // Exclude rows whose title starts with 'Roster:' or isDeleted
  const rawItems = details.items || [];
  const validItems = rawItems
    .filter((item) => !item.isDeleted && !(item.title && item.title.startsWith('Roster:')))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  // Seed clock from details.startTime falling back to parseStartTimeFromRunsheetName
  const startTimeRaw = (details.startTime && details.startTime.trim()) || parseStartTimeFromRunsheetName(details.name);
  const startMinutes = parseTimeToMinutes(startTimeRaw);
  const times = classicTimes(validItems, startMinutes);
  const rows: RunsheetExportRow[] = validItems.map((item, index) => {
    const own = times.rows[index];
    if (own.section) {
      const setTime = sanitizeTextForFont(setTimeText(own.section, startMinutes));
      return { ...buildExportRow(item, '', '', dynamicCols), section: { setTime } };
    }
    const duration = own.duration > 0 ? formatDurationToHMS(own.duration) : '';
    return buildExportRow(item, formatMinutesToTimeWithSeconds(own.startMinutes), duration, dynamicCols);
  });

  const channelName = details.name || '';
  const parsedTitle = channelName ? extractChannelTitleDisplay(channelName) : '';
  const roster = buildExportRoster(rawItems, dynamicCols, options.roster);
  const parsedDate = channelName ? formatChannelDateDisplay(channelName) : '';
  const parsedTime = channelName ? extractChannelTime(channelName) : '';
  const parsedCampus = channelName ? extractRunsheetCampus(channelName) : null;

  const scope = `Service: ${parsedTitle} ${parsedTime}`.trim();

  return {
    channelId: details.channelId,
    name: sanitizeTextForFont(channelName),
    // The heading is the runsheet's full name, exactly as the app shows it.
    title: sanitizeTextForFont(channelName),
    date: sanitizeTextForFont(parsedDate),
    time: sanitizeTextForFont(parsedTime),
    campus: parsedCampus,
    subtitle: sanitizeTextForFont(details.subtitle || ''),
    scope: sanitizeTextForFont(scope),
    startTime: startTimeRaw,
    totalDuration: formatDurationToHMS(times.totalMinutes),
    columns,
    rows,
    roster,
  };
}

/**
 * Mirrors EventTeamRosterCard: hidden when Rock manages this runsheet but has no
 * roster for it; otherwise vital roles (Rock first, stored `Roster:` rows as the
 * fallback) plus the platform roles read from the schedule rows.
 */
function buildExportRoster(
  items: RunsheetItemRow[],
  columns: DynamicAttributeColumn[],
  input?: RunsheetExportRosterInput | null,
): RunsheetExportRoster | null {
  if (input && input.rockManaged && input.success && !input.linked) return null;

  const rock: RosterRockSource | undefined = input
    ? { linked: input.linked, readFailed: !input.success, roles: input.roles }
    : undefined;
  const platform = computePlatformRoles(items, columns);
  const people = (value: string) =>
    sanitizeTextForFont(
      parsePeopleString(value)
        .map((p) => scrubPersonValue(p.name))
        .filter((name) => name && name !== '—')
        .join(', '),
    );

  return {
    serviceRoles: VITAL_ROLES.map((role) => ({
      label: role,
      value: people(getVitalRoleValue(role, items, columns, rock)),
    })),
    platformRoles: [
      { label: 'Runsheet Huddle', value: people(platform.runsheetHuddle) },
      { label: 'Huddle Hype', value: people(platform.huddleHype) },
      { label: 'MC 1', value: people(platform.mc1) },
      { label: 'MC 2', value: people(platform.mc2) },
      { label: 'Preacher', value: people(platform.preacher) },
      {
        label: 'Wrap/Up Announcements',
        value: sanitizeTextForFont(runsheetRichTextToPlainText(platform.wrapText)),
      },
    ],
  };
}

function buildExportRow(
  item: RunsheetItemRow,
  start: string,
  duration: string,
  dynamicCols: DynamicAttributeColumn[],
): RunsheetExportRow {
  const rawTitle = readRunsheetCellValue(item, 'ACTIVITYTITLE') || item.title || '';
  const plainTitle = runsheetRichTextToPlainText(rawTitle);
  const activityTitle = sanitizeTextForFont(plainTitle);
  const rowTitle = sanitizeTextForFont(item.title || plainTitle);

  const values: Record<string, string> = {
    start,
    duration,
    activityTitle,
  };

  for (const col of dynamicCols) {
    const rawVal = readRunsheetCellValue(item, col.key);
    let cellText: string;

    if (col.fieldTypeId === ROCK_PERSON_FIELD_TYPE_ID || isPersonColumn(col)) {
      cellText = scrubPersonValue(rawVal);
    } else {
      // NOTE: Only person-sourced values are scrubbed; authored free text
      // renders verbatim as in the UI (no global regex scrub).
      cellText = runsheetRichTextToPlainText(rawVal);
    }

    values[col.key] = sanitizeTextForFont(cellText);
  }

  return {
    id: item.id,
    order: item.order,
    title: rowTitle,
    activityTitle,
    start,
    duration,
    values,
  };
}
