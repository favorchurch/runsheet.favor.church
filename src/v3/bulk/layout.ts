import { DURATION_FIELD_KEY, TITLE_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { detailColumnKey } from '@/v3/sync/overlay';
import { TEAM_VIEWS, formatClock, type TeamViewId } from '@/v3/workspace/model';

/** One column of the grid, in table order (SPEC 13.5). */
export interface TableColumn {
  /** Field key for editable columns; 'START' and 'PEOPLE' for the view-only ones. */
  key: string;
  label: string;
  kind: 'title' | 'start' | 'minutes' | 'people' | 'rich';
  /** Width name: the CSS variable --v3-bk-<width> holds its width for the current screen. */
  width: 'act' | 'start' | 'min' | 'ppl' | 'detail' | 'band' | 'screens' | 'broadcast' | 'lighting' | 'audio' | 'team';
  /** The team view this column belongs to (Platform reads People). */
  team?: TeamViewId;
  /** Index among the editable cells (Tab order), when editable. */
  edit?: number;
}

const TEAM_WIDTH: Partial<Record<TeamViewId, TableColumn['width']>> = {
  band: 'band',
  screens: 'screens',
  broadcast: 'broadcast',
  lighting: 'lighting',
  audio: 'audio',
};

/**
 * Activity (with its start time), Duration, People, Detail, then each team note, on every width.
 * People is view only; the rest are editable and take Tab in this order.
 */
export function tableColumns(plan: Pick<ServicePlan, 'columns'>): TableColumn[] {
  const detailKey = detailColumnKey(plan.columns);
  const rich = plan.columns.filter((column) => column.kind === 'richText');
  rich.sort((a, b) => Number(b.key === detailKey) - Number(a.key === detailKey));
  const columns: TableColumn[] = [
    { key: TITLE_FIELD_KEY, label: 'Activity', kind: 'title', width: 'act' },
    // Issue 322: no Start column; the start time shows inside the Activity cell.
    { key: DURATION_FIELD_KEY, label: 'Duration', kind: 'minutes', width: 'min' },
    { key: 'PEOPLE', label: 'People', kind: 'people', width: 'ppl', team: 'platform' },
    ...rich.map((column): TableColumn => {
      if (column.key === detailKey) return { key: column.key, label: 'Detail', kind: 'rich', width: 'detail' };
      const team = TEAM_VIEWS.find((view) => view.columnKey === column.key)?.id;
      return { key: column.key, label: column.name, kind: 'rich', width: (team && TEAM_WIDTH[team]) || 'team', team };
    }),
  ];
  let edit = 0;
  for (const column of columns) if (column.kind !== 'start' && column.kind !== 'people') column.edit = edit++;
  return columns;
}

/** How the team view marks a column: its own column emphasised, other team columns quiet. */
export function teamEmphasis(column: Pick<TableColumn, 'team'>, view: TeamViewId): 'hit' | 'dim' | null {
  if (view === 'all' || !column.team) return null;
  return column.team === view ? 'hit' : 'dim';
}

/** Sideways position of the grid: shadow on Activity, Show more columns, the position bar thumb. */
export interface ScrollState {
  scrolled: boolean;
  end: boolean;
  fits: boolean;
  /** Position bar thumb, in percent of the bar. */
  thumbLeft: number;
  thumbWidth: number;
}

export function scrollState(scrollLeft: number, scrollWidth: number, clientWidth: number): ScrollState {
  const max = scrollWidth - clientWidth;
  return {
    scrolled: scrollLeft > 2,
    end: scrollLeft >= max - 2,
    fits: max <= 2,
    thumbLeft: scrollWidth > 0 ? (scrollLeft / scrollWidth) * 100 : 0,
    thumbWidth: scrollWidth > 0 ? Math.min(100, (clientWidth / scrollWidth) * 100) : 100,
  };
}

/** "Show more columns" scrolls about one screen of the columns beside Activity. */
export function moreColumnsStep(clientWidth: number, stickyWidth: number): number {
  return Math.max(160, Math.round((clientWidth - stickyWidth) * 0.8));
}

/** Where the grid scrolls so a column sits right next to the sticky Activity column. */
export function locateLeft(columnLeft: number, stickyWidth: number): number {
  return Math.max(0, columnLeft - stickyWidth);
}

/** The thin campus time row of a running service in the grid (SPEC 13.5, R8). */
export function gridTimeLine(minutes: number, campusName: string, rowsAbove = true): string {
  const time = `${formatClock(Math.floor(minutes))} ${campusName} time.`;
  // Before the first row nothing is above it to speak of.
  return rowsAbove ? `${time} Rows above were planned for earlier.` : time;
}

/** What tapping a view-only cell explains (SPEC 13.5, R6-G15). */
export const VIEW_ONLY_HINT = {
  start: 'Start times follow the durations before them. Change Min to move a start.',
  people: 'People are edited in the timeline.',
} as const;
