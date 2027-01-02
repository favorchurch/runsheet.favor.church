'use client';

import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { currentServiceKeys, keyEditWrites, OtherServiceKeyOffer } from '@/v3/songs/key';
import { SaveBar } from '@/v3/draft/ui/SaveBar';
import { recordSavedFieldChanges } from './cardsDraft/savedSongKeys';

import {
  ArrowsRightLeftIcon,
  ArrowsUpDownIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  EllipsisHorizontalIcon,
  PencilIcon,
  PencilSquareIcon,
  PlusIcon,
  SignalIcon,
  SignalSlashIcon,
  TrashIcon,
  ViewColumnsIcon,
} from '@heroicons/react/24/outline';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { isRichTextEmpty } from '@/lib/richText';
import { formatShift } from '@/lib/v3/plan/duration';
import { fieldValuesEqual } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY, sectionToStored, walkRows } from '@/lib/v3/plan/sections';
import type { SectionChange, SectionRemoval } from '@/lib/v3/sections/change/types';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type ActivitySnapshot,
  type PlanActivity,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import { BulkGridContext, type BulkGridContextValue } from '@/v3/bulk/context';
import { HistoryContext, useBulkUndo, type BulkTools, type HistoryStep, type HistoryWalk, type StepResult } from '@/v3/bulk/history';
import { gridTimeLine } from '@/v3/bulk/layout';
import { createRowCommands } from '@/v3/bulk/rows/rowCommands';
import { ZoomPills, createZoomStore } from '@/v3/bulk/zoom';
import { EDITING_OFF, EDITING_ON } from '@/v3/live-edit/finishMessage';
import { phaseWord, servicePhase, type ServiceWindow } from '@/v3/live-edit/lifecycle';
import { ServicePicker } from '@/v3/live-edit/ServicePicker';
import { campusTimeLine, earlierSummary, elapsedCount } from '@/v3/live-edit/timeline';
import type { LiveService } from '@/v3/live-edit/useLiveService';
import { OUTDATED_CHANGE, OUTDATED_UNSURE, reportActionError } from '@/v3/recovery/appUpdate';
import { SectionEditorContext } from '@/v3/sections/sheet/editorContext';
import { removalMoves, rowsUnder } from '@/v3/sections/sheet/model';
import { useSectionChanges, type SectionSheetAsk } from '@/v3/sections/sheet/useSectionChanges';
import { foldedHeadingIndex, headingTimes } from '@/v3/sections/timeline/heading';
import { cellValue, cellWriter, fieldName, readsAsOneOf, sameFor, type CellSync, type RefusedStep } from '@/v3/sync/fieldCells';
import { fieldKey, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { detailColumnKey, storedValue } from '@/v3/sync/overlay';
import { newOpId } from '@/v3/offline/draft';
import { fieldsOf, takeAnswer, UNPICKED_SONG, type RunsheetDraft } from '@/v3/draft/model';
import { ROW_MARK_CLASS, RowTag } from '@/v3/draft/ui/marks';
import { EditorDraftContext } from '@/v3/editor/draftContext';
import { titleToStored } from '@/v3/sync/values';
import type { CopiedRows } from '@/v3/actions/ServiceActions';
import type { CopyUndoClient } from '@/v3/draft/copyUndo';
import { COPY_STEP, useCopyStep } from './cardsDraft/useCopyStep';
import { PREP_STEP, usePrepStart } from '@/v3/prep/usePrepStart';
import { withReset } from '@/v3/reset/menuItem';
import { useResetPage } from '@/v3/reset/useReset';
import type { PrepHost } from '@/v3/prep/types';
import { useCardsDraft, type DraftHost, type ReorderHandle, type StoredResult } from './cardsDraft/useCardsDraft';
import { storedSections } from '@/v3/sections/bulk/stored';
import { useViewportFlags } from '@/v3/live-edit/useViewport';
import { ReadingRow, WorkspaceBar, type ReorderBarProps, type WorkspaceBarState } from '@/v3/live-edit/WorkspaceBar';
import { HINT_TIPS, MotionProvider, useMotion, type MotionPreference } from '@/v3/motion';
import { Button, Dialog, Dot, LiveRegion, Menu, PanelRightIcon, Tag, Toast, VisuallyHidden, type MenuItem, type RowSyncState } from '@/v3/ui';
import { afterOverlayStep, isOverlayStep, useOverlayHistory, leavingWithOverlay } from '@/v3/ui/overlayHistory';
import { ApplyLine, dayWords } from '@/v3/apply/ApplyLine';
import { ApplyContext } from '@/v3/apply/useApply';
import { restoreScroll } from '@/v3/shell/scrollMemory';
import { COLUMN_MIN_WIDTH } from '@/v3/editor/morph';
import { ActivityBody } from './ActivityBody';
import { BulkBarTools, usePhoneBar } from './BulkBarTools';
import { ActivityItem, type ItemSwipe, type SwipeSide } from './ActivityItem';
import { RecentChangesSection } from './Changes';
import { formatFavorMinutes, type GlobalViewerTime } from './globalTime';
import { GlobalMark } from '@/v3/global-mark/GlobalMark';
import { KeyRolesDisclosure, KeyRolesSection } from './KeyRoles';
import { KeyRolesStrip } from './KeyRolesStrip';
import { useRosterMark } from './useCurrentRoster';
import { runsheetRsvpHref } from '@/lib/v3/bridge/rsvpLink';
import { RsvpCheckInLink } from '@/v3/bridge/RsvpCheckInLink';
import { useRsvpLink } from '@/v3/bridge/RsvpLinkContext';
import {
  collapsedLine,
  formatClock,
  formatDuration,
  insertAfter,
  isRelevant,
  isRoleFilled,
  lastActivityId,
  matchesTeamView,
  MC_TALKING_POINTS,
  moveLocal,
  noteLine,
  notesColumnLabel,
  peopleNames,
  previousActivityId,
  retime,
  teamsWithNotes,
  teamView,
  type TeamView,
  type TeamViewId,
} from './model';
import { PreacherNotesDisclosure, PreacherNotesLoading, PreacherNotesSection, usePreacherNotes } from './PreacherNotes';
import { DROP_TO_CANCEL, RELEASE_TO_CANCEL, movesBetween } from './reorder';
import type { OnRoleSaved } from './rolePicker/useRolePicker';
import { BackLink } from './states';
import { captureReadingAnchor, restoreReadingAnchor, type ReadingAnchor } from './readingPosition';
import { CarryContext, type SavedCopyMarks } from './savedView';
import type { BulkControls, BulkRowOperations, WorkspaceActions, WorkspaceChange, WorkspaceChanges, WorkspaceSong } from './types';
import { useOnline } from './useOnline';
import { rowFlipKey, useRowMotion, type MarkOptions } from './useRowMotion';
import { createVisit, heldValues, keptValues, skippedMessage, RESTORE_HOLD_MS, type Visit } from './historyVisit';
import { useActivitiesHint } from './useActivitiesHint';
import { useReorder, type UseReorderParams } from './useReorder';
import { usePersonId, useReportReordering } from './workspaceContext';
import { useHeld, useSwipeRows } from './useSwipeRows';
import { TypeControls } from '@/v3/type-controls/TypeControls';
import { CompareTable, serviceHref, type OpenService } from '@/v3/actions/CompareTable';
import {
  BACK_PARAM,
  HERE_MS,
  backInCompareText,
  clearCompareMark,
  compareToRestore,
  compareToReturnTo,
  rememberCompare,
  stepToOwnTimeline,
  withParam,
  type CompareReturn,
} from './compareReturn';
import { applyStoredSideCollapsed, setSideCollapsed, useSideCollapsed } from './useSideCollapsed';
import { compactName, compactTime } from '@/v3/actions/compareModel';
import type { CompareSet } from '@/v3/actions/useCompareSet';
import { CompareSheet } from '@/v3/actions/CompareSheet';
import { columnName, EditorServiceContext, keysCovered, type EditOther } from './otherEditor/shared';
import { ServiceTabs } from '@/v3/service-day/ServiceTabs';
import { dayOf, rememberDay, servicesOfDay, switchesTo } from '@/v3/service-day/day';
import { findRow, placeFor, rowName, trackPlace, type GridPlace, type Place } from '@/v3/service-day/place';
import { useKeptMarks } from '@/v3/draft/kept';
import { ViewSelector } from './ViewSelector';
import { useViewParam } from './useViewParam';
import { parseView, TIMELINE, withView } from './viewParam';

/**
 * Pass as `flash` to turn change awareness on. Rows are never tinted for a remote change (SPEC 14.9),
 * so there is nothing to put in the set: it is always empty.
 */
export const CHANGE_AWARENESS_ON: ReadonlySet<number> = new Set();

/** Title and length of an activity added with Add below or Add activity, before it is edited. */
export const NEW_ACTIVITY_TITLE = 'New activity';
export const NEW_ACTIVITY_MINUTES = 5;
/** What the save engine holds where there is none. */
const NO_EDITS: FieldSyncSnapshot = { entries: new Map(), lastSavedAt: null, online: true };
const TOAST_MS = 10_000;
/** A running service opens with this much of the last earlier activity above the campus time line. */
const ONE_EARLIER_ROW = 56;
/** Room left above an activity opened from compare, under the sticky header. */
const REVEAL_GAP = 8;

// T11: editing layouts. Bulk edit replaces the timeline under the same header.
export type WorkspaceLayout = 'timeline' | 'bulk';

/** Another service of today, for the Runsheet tab's title picker. */
export interface TodayChoice {
  id: number;
  title: string;
  time?: string;
  window: ServiceWindow;
}

export interface ServiceWorkspaceProps {
  plan: ServicePlan;
  /** Service name, e.g. "Sunday Service". */
  title: string;
  /** Start time label, e.g. "9:00 AM": joins the title at 1180 and up, the sub line below. */
  time?: string;
  /** Date, campus and place, e.g. "Sun 13 Dec · Manila · Main Auditorium". */
  sub: string;
  campus?: string;
  backHref?: string;
  // T21 (revision 6): one workspace per service, read-first while live.
  /** How the workspace was opened: the Runsheet tab has no Back and its title is the picker. Default link. */
  entry?: 'tab' | 'link';
  /** Lifecycle and the edit visit (src/v3/live-edit). Without it the service shows no live marks. */
  live?: LiveService;
  /** "Sun 13 Dec": joins the sub line, left out while running under 600 and from 900 to 1179. */
  date?: string;
  /**
   * A Global runsheet (#286): activity times are planned in Manila and shown shifted to the viewer's
   * zone, with the Manila strip above the activities for a viewer outside Manila.
   */
  globalTime?: GlobalViewerTime;
  /** Today's services on the campus (tab entry). The title becomes a picker when there are two or more. */
  services?: readonly TodayChoice[];
  onPickService?: (id: number) => void;
  /** This service was just chosen in the picker: start at its top (or its time line) with focus on the picker. */
  picked?: boolean;
  /** Other editors' initials, in the workspace bar (planners only). */
  presence?: ReactNode;
  /** The Timeline / Bulk edit switch. Without it the bar has no switch. */
  onLayoutChange?: (layout: WorkspaceLayout) => void;
  /**
   * Issue 303: compare, opened from the toggles in Cards and from the More menu in the Table (issue 670). It shows the compare table in place of the
   * timeline or the grid, under the same header. Its service list also names the day's tabs.
   */
  compare?: CompareSet;
  /** Runsheet 542: opens another service's activity in an editor here, over compare. */
  editOther?: EditOther;
  /** Sends a step of Undo that has not left yet (before another service replaces this one). */
  flushSaves?: () => void;
  // end T21
  /** Time of the last confirmed save, e.g. "9:46 AM". */
  savedAt?: string;
  /** Songs per activity id, with key and BPM when Rock has them. */
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  changes?: WorkspaceChanges;
  /** Structural plan writes: a confirmed delete in Cards, and Undo and Redo. Editors only; without them the timeline is read-only. */
  actions?: WorkspaceActions;
  /** The activity editor. Edit is offered only when one is given. */
  renderEditor?: (activity: PlanActivity, close: () => void) => ReactNode;
  /** Header "More actions" menu (share, export, history...). Not rendered when empty. */
  moreItems?: MenuItem[];
  /** Extra header controls owned by other features (presence, layout switch, share). */
  headerTools?: ReactNode;
  onChangeRole?: OnRoleSaved;
  roleOptions?: Readonly<Record<string, readonly string[]>>;
  /** Forces the connection state (fixtures). Defaults to the browser's. */
  offline?: boolean;
  /** Initial UI state (fixtures and deep links). */
  initial?: {
    expanded?: number[];
    view?: TeamViewId;
    disclosures?: Array<'roles' | 'notes'>;
    confirmDelete?: number;
    /** T21: the Earlier band starts folded. */
    hideEarlier?: boolean;
    /** This activity starts swiped open (fixtures): start = Edit, end = Duplicate and Delete. */
    swiped?: { id: number; side: SwipeSide };
    /** Starts in the reordering state (fixtures): see useReorder. */
    reorder?: UseReorderParams['initial'];
    /** Shows the first-use tip line at once, without the peek and without using up the person's one showing (fixtures). */
    tip?: boolean;
    /** The section sheet open at the start (fixtures). */
    sheet?: SectionSheetAsk;
  };
  /** The account sheet's Motion setting. Without it the workspace follows the system. */
  motionPreference?: MotionPreference;
  // T12: change awareness (src/v3/awareness). Optional; without them the timeline is unchanged.
  /**
   * Turns change awareness on (a remote reload keeps the reader's place). It no longer tints rows:
   * someone else's change is marked by the dot, the change line and the toast alone (SPEC 14.9, 14.20 S2).
   */
  flash?: ReadonlySet<number>;
  /** Activity id -> who else has it open in the editor, shown as "<name> is editing". */
  editing?: Readonly<Record<number, string>>;
  /** The activity open in this person's editor (null when closed), announced to others. */
  onEditingChange?: (itemId: number | null) => void;
  // end T12

  // T11: editor, save states and bulk edit. All optional: without them the workspace is as above.
  /** Replaces the planner's header save chip (SPEC sync table). Viewers keep "Updated". */
  sync?: ReactNode;
  /** Marks per activity row of a step of Undo that is not stored: Changed, Not saved. */
  rowSync?: Readonly<Record<number, RowSyncState>>;
  /** `bulk` renders renderBulk in place of the timeline and context column. */
  layout?: WorkspaceLayout;
  /** `readOnly` is set for view-only people (#305): the grid must render with editing off. */
  renderBulk?: (rows: PlanActivity[], controls: BulkControls) => ReactNode;
  /** Lays unsaved local values over the activities before they are shown (timeline, editor, grid). */
  overlay?: (rows: PlanActivity[]) => PlanActivity[];
  /**
   * Issue 307: the field save a step of Undo writes a cell through, in Cards. Without it only row changes can be
   * taken back there.
   */
  fieldSync?: CellSync;
  /** Told which activities the plan holds after every structural change or reload. */
  onRowsChange?: (rows: readonly PlanActivity[]) => void;
  /** Opens the editor on this activity at first render (fixtures and deep links). */
  initialEditingId?: number;
  /**
   * Opens the workspace at this activity (a link from compare, `?activity=`): scrolled to it, with its
   * editor open for a planner who may edit now. Reading a running service only scrolls to it.
   */
  focusActivityId?: number;
  /** Moves to another page in the app (router.push). Defaults to a full page load. */
  navigate?: (href: string) => void;
  /** Issue 670: the address of another service of the day, and what reads that page ahead. */
  serviceHref?: (channelId: number) => string;
  preload?: (href: string) => void;
  /** The signed-in person: the first-use hint is shown once for each person (SPEC 14.8). */
  personId?: number;
  /**
   * Save and Cancel (runsheet 542): whose draft is kept and how it is saved. Every editor works on a draft; without
   * this (a fixture, a test) it is kept nowhere and Save cannot store it.
   */
  draft?: DraftHost;
  /** Told while a draft is open, found or being saved. */
  onDraftChange?: (open: boolean) => void;
  /** Issue 543: the last copy into this service, and the server calls its Undo makes. */
  copied?: CopiedRows;
  copyUndo?: CopyUndoClient;
  /** Issue 543: the event the prep start is measured against and how it is changed. Without it there is no prep line. */
  prep?: PrepHost;
  /**
   * The campus's own date now. `live.clock` is dated as the service while it runs across midnight, so it cannot say
   * whether the service is today's. Defaults to it (fixtures).
   */
  today?: string;
  /** Issue 624: this is the saved copy of the runsheet, shown read-only while the current one is read. */
  saved?: SavedCopyMarks;
  /** Issue 555: a line under the header, in Cards and the Table. */
  notice?: ReactNode;
}

const activityLabel = (activity: PlanActivity) => activity.titleText || 'Untitled activity';

/** A row on a Global viewer's clock: every planned time moves, and all else is kept. */
const onViewerClock = (row: PlanActivity, shift: number): PlanActivity => ({
  ...row,
  plannedStartMinutes: row.plannedStartMinutes + shift,
  plannedEndMinutes: row.plannedEndMinutes + shift,
  ...(row.liveEndMinutes === undefined ? {} : { liveEndMinutes: row.liveEndMinutes + shift }),
});

/** A heading's set time is no plan column, so reading a row as one of its versions asks for it here. */
/** A service's address with the view on screen in it: a switch from the Table opens the Table. */
const withViewOf = (href: string, bulk: boolean) => {
  const [path, search = ''] = href.split('?');
  return path + withView(search, bulk ? { view: 'bulk', with: [] } : TIMELINE);
};

const sameSection = (row: PlanActivity, versions: readonly PlanActivity[]) => versions.some((version) => sectionToStored(version.section) === sectionToStored(row.section));

/** A section heading with nothing to open: no people, detail, team notes or songs. */
const hasNothingToOpen = (heading: PlanActivity, songCount: number) =>
  songCount === 0 &&
  peopleNames(heading).length === 0 &&
  isRichTextEmpty(heading.detail || '') &&
  heading.teamNotes.every((note) => isRichTextEmpty(note.value));

function has(rows: readonly PlanActivity[], id: number): boolean {
  return rows.some((row) => row.id === id);
}

function neighbourId(rows: readonly PlanActivity[], id: number, direction: 'up' | 'down'): number | undefined {
  const index = rows.findIndex((row) => row.id === id);
  return index < 0 ? undefined : rows[direction === 'up' ? index - 1 : index + 1]?.id;
}

function toggled<T>(set: ReadonlySet<T>, key: T): Set<T> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/**
 * A title whose played song key reads as a small outlined badge after it (final review H2):
 * reads the stored SONGKEYS value first, and the title only when none is stored.
 */
function TitleWithKey({ activity }: { activity: Pick<PlanActivity, 'titleText' | 'songKeys' | 'fields'> }) {
  const current = currentServiceKeys(activity);
  if (current.source === 'stored') {
    return (
      <>
        {activity.titleText}{' '}
        <span className="v3-act-key">{current.text}</span>
      </>
    );
  }
  if (current.source === 'title') {
    const parts = titleKeys(activity.titleText);
    if (parts) {
      return (
        <>
          {parts.name}{' '}
          <span className="v3-act-key">
            <span className="v3-vh">{parts.lead}</span>
            {parts.text}
            <span className="v3-vh">{parts.tail}</span>
          </span>
        </>
      );
    }
  }
  return <>{activity.titleText}</>;
}

/**
 * The wide row's notes column (issue 330). All: the MC talking points (the activity's Detail) up to two
 * lines, then one muted line naming the teams that have a note. Platform: the MC talking points. A team:
 * its note up to three lines, or a dash named "No Band note".
 */
function NotesCell({ activity, view }: { activity: PlanActivity; view: TeamView }) {
  if (view.id === 'all') {
    const mc = noteLine(activity.detail);
    const teams = teamsWithNotes(activity);
    return (
      <>
        {mc ? (
          <span className="v3-act-mc">
            <VisuallyHidden>{MC_TALKING_POINTS}: </VisuallyHidden>
            {mc}
          </span>
        ) : null}
        {teams.length > 0 ? <span className="v3-act-teams">Notes for {teams.join(', ')}</span> : null}
      </>
    );
  }
  const name = view.id === 'platform' ? MC_TALKING_POINTS : view.label;
  const text = view.id === 'platform' ? noteLine(activity.detail) : noteLine(activity.teamNotes.find((note) => matchesTeamView(note.key, view))?.value ?? '');
  if (!text) {
    return (
      <span className="v3-act-none" role="img" aria-label={`No ${name} note`}>
        —
      </span>
    );
  }
  return (
    <span className="v3-act-note">
      <VisuallyHidden>{name}: </VisuallyHidden>
      {text}
    </span>
  );
}

/**
 * The right column's one control (issue 330): the last item of the second bar at 1180 and up. Collapsed,
 * it carries "Key roles 8 of 10" so the fill count stays in view. The stylesheet reads the device's
 * choice from <html> for its look, so it is right from the first paint.
 */
function DetailsToggle({ collapsed, filled, total, onToggle }: { collapsed: boolean; filled: number; total: number; onToggle: () => void }) {
  const name = collapsed ? 'Show Key roles and Preacher notes' : 'Hide Key roles and Preacher notes';
  return (
    <button type="button" className="v3-wsbar-det" aria-pressed={!collapsed} aria-label={name} title={name} onClick={onToggle}>
      <span className="v3-wsbar-det-l" aria-hidden="true">
        Key roles{' '}
        {total > 0 ? (
          <b>
            {filled} of {total}
          </b>
        ) : null}
      </span>
      <PanelRightIcon className="v3-ic" />
    </button>
  );
}

function changeLine(change: WorkspaceChange): string {
  return change.shift ? change.text : `Changed ${change.when}: ${change.text}`;
}

/**
 * The service workspace (SPEC "Service workspace", "Views", revision 6 section 13): sticky service
 * header, the timeline with collapsed and expanded activities, the floating team view selector, key
 * roles and restricted preacher notes (a collapsible right column at 1180 and up, 320 wide to 1439 and
 * 400 from 1440, disclosures below; issue 330), and
 * the planner controls. A service link and the Runsheet tab render this same workspace; only the
 * entry differs. A running service shows the Earlier band and the campus time line. A planner edits it
 * as any other service (2026-12-20); Finish editing switches to reading until Edit is tapped (13.4). Controls a person cannot use are
 * not rendered: viewers and volunteers get no edit controls and no workspace bar.
 */
export function ServiceWorkspace(props: ServiceWorkspaceProps) {
  // A running service is calm for everyone looking at it, editing on or off (SPEC 14.2, 14.10).
  return (
    <MotionProvider preference={props.motionPreference} serviceRunning={props.live?.phase === 'running'}>
      <WorkspaceView {...props} />
    </MotionProvider>
  );
}

/** The open editor is playing its way out: it takes no taps, and it closes whatever is opened in it. */
const editorLeaving = () => document.querySelector('.v3-ws-editor > .v3-ed[inert]') !== null;

/** What a control is called, to find it again on a header drawn anew: its words, else its spoken name. */
const controlName = (el: Element) => el.textContent?.trim() || el.getAttribute('aria-label') || null;

function WorkspaceView(props: ServiceWorkspaceProps) {
  const { plan, actions, songs, renderEditor, initial, live } = props;
  const online = useOnline();
  const offline = props.offline ?? !online;
  // runsheet#455: RSVP's team check-in, in the header from 900 and on the Key roles row below that.
  const rsvpLink = useRsvpLink();
  const rsvpHref = rsvpLink && !offline ? runsheetRsvpHref(plan.name, rsvpLink) : null;
  const rsvpRow = rsvpHref ? <RsvpCheckInLink href={rsvpHref} className="v3-door-row" /> : undefined;
  // T21: a planner is someone who may edit this runsheet; while reading a running service they
  // still get no edit control until Edit is tapped.
  const planner = plan.canEdit && Boolean(actions);
  const phase = live?.phase ?? 'upcoming';
  const running = phase === 'running';
  const readFirst = planner && Boolean(live?.readFirst);
  const canEdit = planner && !readFirst;
  // T21: no bulk edit and no editor until a planner reading a running service taps Edit, whatever
  // layout or open activity was asked for. The editor and grid work on the draft, so they
  // need the edit right, not the structural actions.
  const editorAllowed = plan.canEdit && !readFirst;
  // #305: view-only people may switch to the table too; theirs renders read-only.
  const viewer = !plan.canEdit;
  // Issue 303: compare shows in place of the timeline or grid while another service is toggled on.
  // Reading a running service has no toggles, so it never shows compare.
  const compare = props.compare;
  const comparing = Boolean(compare?.active) && !readFirst;
  const bulk = (editorAllowed || viewer) && props.layout === 'bulk' && props.renderBulk !== undefined;
  // Issue 336: the view on screen is in the address, so Back and Forward move between Timeline, Bulk
  // edit and Compare.
  const { onLayoutChange } = props;
  const bulkAvailable = (editorAllowed || viewer) && props.renderBulk !== undefined && onLayoutChange !== undefined;
  const others = comparing && compare ? compare.slots.filter((slot) => slot.service.channelId !== plan.channelId).map((slot) => slot.service.channelId) : [];
  // Issue 330: the compare being put back, until its columns are read (see the effect on them below).
  const pendingReturn = useRef<CompareReturn | null>(null);
  function restoreCompare(entry: CompareReturn): boolean {
    if (!compare || entry.with.length === 0) return false;
    pendingReturn.current = entry;
    compare.restore(entry.with);
    return true;
  }
  const channelId = plan.channelId;
  const serviceAddress = (id: number) => props.serviceHref?.(id) ?? '/services/' + id;
  // Back and Forward, seen before the view param moves the view, so compare still reads as it was when
  // the step was taken. A listener of its own would run after that update in a browser (issue 423).
  function onHistoryStep(): boolean {
    // Back that only closed an editor or a sheet leaves compare as it is.
    if (isOverlayStep()) return false;
    const entry = compareToRestore(channelId);
    if (entry) return !readFirst && !compare?.active && restoreCompare(entry);
    // Forward again to the timeline step this service's own column made: compare closes, as it did then.
    // A compare made on that step carries the same mark, and moving between its views keeps compare.
    const step = compareToReturnTo(channelId);
    if (step && step.from === channelId && compare?.active && parseView(window.location.search).view !== 'compare') compare.clear();
    return false;
  }
  const { cancelRestore, keepDraft } = useViewParam({
    onStep: onHistoryStep,
    current: { view: comparing ? 'compare' : bulk ? 'bulk' : 'timeline', with: others },
    bulkAvailable,
    // The service list is read once the page is idle, so toggles may not exist yet: compare waits for it.
    compareAvailable: compare !== undefined && !readFirst && (compare.toggles.length > 0 || compare.listing === 'loading'),
    apply: (target) => {
      if (target.view === 'compare') {
        compare?.apply(target.with);
        // An address names Compare and not the view under it. That is Cards, as on a reload.
        if (bulk) onLayoutChange?.('timeline');
        return;
      }
      compare?.clear();
      onLayoutChange?.(target.view);
    },
    settling: compare?.settling ?? false,
    frozen: props.saved !== undefined,
    owns: () => !switchesTo(channelId, window.location.href),
  });
  // SPEC 14.4: one swiped row at a time, and while one is open or a finger is down nothing incoming lands (14.9).
  const swipe = useSwipeRows(canEdit, initial?.swiped);
  const motion = useMotion();
  const personFromRoute = usePersonId();
  const applyDay = useContext(ApplyContext);

  // Issue 624: what the saved copy of this runsheet had open, for the fresh one in its place.
  const carry = useContext(CarryContext);
  const [carried] = useState(() => (!props.saved && carry?.taken?.channelId === plan.channelId ? carry.taken : null));
  const [notes, setNotes] = usePreacherNotes(plan.preacherNotes);
  const [rows, setRows] = useState<PlanActivity[]>(plan.activities);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(carried?.expanded ?? initial?.expanded ?? []));
  // Issue 670: switched here from another service of the day, it opens at the place that one was left at.
  const [arrived] = useState(() => placeFor(channelId));
  const [viewId, setViewId] = useState<TeamViewId>(carried?.view ?? arrived?.team ?? initial?.view ?? 'all');
  const [disclosures, setDisclosures] = useState(() => new Set(carried?.disclosures ?? initial?.disclosures ?? []));
  const [hideEarlier, setHideEarlier] = useState(initial?.hideEarlier ?? false);
  const [confirmDelete, setConfirmDelete] = useState<PlanActivity | null>(
    () => plan.activities.find((a) => a.id === initial?.confirmDelete) ?? null,
  );
  // T11: initialEditingId. A link from compare opens its activity's editor only where editing is on now.
  const [editingId, putEditingId] = useState<number | null>(
    () => props.initialEditingId ?? (editorAllowed && !bulk && props.focusActivityId !== undefined ? props.focusActivityId : null),
  );
  // An editor on its way out would close what is opened in it, so that opens in a new one.
  const [editorRound, setEditorRound] = useState(0);
  const setEditingId = useCallback((next: SetStateAction<number | null>) => {
    if (typeof next === 'number' && editorLeaving()) setEditorRound((round) => round + 1);
    putEditingId(next);
  }, []);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // Issue 351: the text cell open in the grid (for the bar's format tools).
  const [tools, setTools] = useState<BulkTools | null>(null);
  // Issue 351 Z6: the table's zoom and Activity's pin last for this visit and are gone when the runsheet is left.
  const [zoom] = useState(() => arrived?.zoom ?? createZoomStore());
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [toast, setToast] = useState<{ message: string; undo?: HistoryStep } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [compareOpen, setCompareOpen] = useState(false);
  // Issue 307: the undo history belongs to one service. Another service in place starts an empty one, and
  // nothing recorded or still in flight for the last one can write to it.
  const [visit, setVisit] = useState<Visit>(() => createVisit(channelId));
  if (visit.channelId !== channelId) {
    setVisit(createVisit(channelId));
    setToast(null);
  }
  const { history } = visit;
  const channelRef = useRef(channelId);
  channelRef.current = channelId;
  /** An activity an Undo or Redo touched: scrolled into view once its row is rendered. */
  const [reveal, setReveal] = useState<{ id: number } | null>(null);
  const viewport = useViewportFlags();
  const phoneBar = usePhoneBar();
  // Issue 330: the right column's collapse, kept on this device.
  const sideCollapsed = useSideCollapsed();
  useEffect(() => applyStoredSideCollapsed(), []);

  const headerRef = useRef<HTMLElement>(null);
  const rowRefs = useRef(new Map<number, HTMLButtonElement>());
  const pendingAnchor = useRef<ReadingAnchor | null>(null);
  const pendingFocus = useRef<number | null>(null);
  const emptyAddRef = useRef<HTMLButtonElement>(null);
  const focusEmpty = useRef(false);
  // Reading shows Edit twice (14.21 T4): in the header at 900 and up, under it below that. Focus goes
  // to the one on screen.
  const toggleRef = useRef<HTMLButtonElement>(null);
  const readingToggleRef = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);
  const nowRef = useRef<HTMLLIElement>(null);
  const earlierRef = useRef<HTMLLIElement>(null);
  const timelineY = useRef(0);
  const listRef = useRef<HTMLUListElement>(null);

  // A reload from Rock replaces the local copy; expanded rows and the view are kept. While a finger is
  // down or a swiped row is open it waits, and lands the moment that ends (SPEC 14.9).
  const appliedPlan = useRef(plan.activities);
  const appliedRead = useRef(plan);

  useEffect(() => {
    if (!toast || busy) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast, busy]);

  // A view change, Edit or Finish editing keeps the activity being read where it was (13.2).
  useLayoutEffect(() => {
    const anchor = pendingAnchor.current;
    pendingAnchor.current = null;
    if (anchor) restoreReadingAnchor(anchor, rowRefs.current.get(anchor.id)?.closest('li'), (dy) => window.scrollBy(0, dy));
    if (focusToggle.current) {
      focusToggle.current = false;
      const toggles = [toggleRef.current, readingToggleRef.current].filter((el): el is HTMLButtonElement => el !== null);
      // The reading position is kept: focus never scrolls the page.
      (toggles.find((el) => el.getClientRects().length > 0) ?? toggles[0])?.focus({ preventScroll: true });
    }
  });

  useEffect(() => {
    if (focusEmpty.current && rows.length === 0) emptyAddRef.current?.focus();
    focusEmpty.current = false;
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    rowRefs.current.get(id)?.focus();
  }, [rows]);

  // T12: with change awareness on, a reload from Rock (a remote change) keeps the reader where
  // they were. The anchor is read while the old rows are still on screen, then applied once the
  // new rows render, so rows above that grew or shrank do not move the one being read.
  const awareness = props.flash !== undefined;
  const reloadAnchor = useRef<ReadingAnchor | null>(null);
  useLayoutEffect(() => {
    const anchor = reloadAnchor.current;
    reloadAnchor.current = null;
    if (anchor) restoreReadingAnchor(anchor, rowRefs.current.get(anchor.id)?.closest('li'), (dy) => window.scrollBy(0, dy));
  }, [rows]);
  const onEditingChange = useRef(props.onEditingChange);
  onEditingChange.current = props.onEditingChange;
  // Bulk edit hides the editor, and a reload can drop the activity: neither is announced as editing.
  const announcedId = editorAllowed && (comparing || !bulk) && editingId !== null && has(rows, editingId) ? editingId : null;
  useEffect(() => onEditingChange.current?.(announcedId), [announcedId]);
  // end T12

  // A reload that no longer has the activity being confirmed closes the confirmation.
  useEffect(() => {
    setConfirmDelete((current) => (current && !plan.activities.some((a) => a.id === current.id) ? null : current));
  }, [plan.activities]);

  // Issue 307: a step writes cells through this for the whole visit, whether the grid is on screen or not.
  const cells = useRef({ fieldSync: props.fieldSync, columns: plan.columns, songs });
  cells.current = { fieldSync: props.fieldSync, columns: plan.columns, songs };
  /** A step's cell on the Table's draft. Assigned below, once the draft is there. */
  const draftStep = useRef<{
    write: (id: number, key: string, value: string) => boolean;
    writeBatch: (writes: ReadonlyArray<readonly [number, string, string]>) => boolean;
    holds: (id: number, key: string, expected: string) => StepResult;
  }>({
    write: () => false,
    writeBatch: () => false,
    holds: () => 'later',
  });
  const writesFields = props.fieldSync !== undefined;
  const refusedRef = useRef<(step: RefusedStep) => void>(() => undefined);
  useEffect(() => {
    if (!writesFields) return;
    const writer = cellWriter(
      history,
      () => {
        const { fieldSync, columns, songs: named } = cells.current;
        return { rows: rowsRef.current, sync: fieldSync!, snapshot: fieldSync!.getSnapshot(), columns, songs: named };
      },
      (step) => refusedRef.current(step),
    );
    // With the Table's draft on screen a step writes into the draft, and sends nothing.
    history.setCellWriter(
      (id, key, value) => (inTableDraft.current ? draftStep.current.write(id, key, value) : writer.write(id, key, value)),
      (id, key, expected) => (inTableDraft.current ? draftStep.current.holds(id, key, expected) : writer.holds(id, key, expected)),
    );
    return () => history.setCellWriter(null);
  }, [history, writesFields]);

  // Runsheet 542: the draft lives here, above the view switch, so every way out can ask.
  const reorderHandle = useRef<ReorderHandle | null>(null);
  const storedRef = useRef<(before: RunsheetDraft, result: StoredResult, snapshot?: FieldSyncSnapshot) => void>(() => undefined);
  const openTableRef = useRef<() => void>(() => undefined);
  const openCardsRef = useRef<() => void>(() => undefined);
  const draft = useCardsDraft({
    host: props.draft,
    plan,
    rows,
    songs,
    view: bulk ? 'table' : 'cards',
    offline,
    fieldSync: props.fieldSync,
    editingId,
    setEditingId,
    busyRef,
    setBusy,
    onStored: (before, result, seen) => storedRef.current(before, result, seen),
    reorder: reorderHandle,
    openTable: () => openTableRef.current(),
    openCards: () => openCardsRef.current(),
    newRow: () => ({ [TITLE_FIELD_KEY]: titleToStored(NEW_ACTIVITY_TITLE), [DURATION_FIELD_KEY]: String(NEW_ACTIVITY_MINUTES) }),
  });
  const draftRows = draft.rows;
  // Runsheet 255: Convert to section and Section timing store at once, outside the draft, each with its Undo.
  // The callbacks run after this render, so they use what is declared further down.
  const applySection = actions?.applySectionChange;
  const sections = useSectionChanges({
    plan,
    rows,
    // The server checks its title and set time; this also spares a request when the change is on screen already.
    actions: applySection && {
      ...actions,
      applySectionChange: async (input) =>
        input.remove && !untouched(input.remove.itemId)
          ? { status: 'conflict', itemId: input.remove.itemId, field: SECTION_FIELD_KEY, theirs: '', by: null }
          : applySection(input),
    },
    offline,
    shift: props.globalTime?.shiftMinutes ?? 0,
    history,
    busyRef,
    setBusy,
    channelRef,
    stored: (update) => {
      draft.clearSaved();
      apply(update);
      draft.stored(update);
    },
    // In the Table a step changes its draft, and only where the cells still hold what the step left.
    draftStep: () => (inTableDraft.current ? draftSectionStep : null),
    said: (message, undo) => setToast({ message, undo }),
    fail: (message) => fail(message),
    titleOf: (id) => titleOf(id) ?? 'this row',
    initial: initial?.sheet,
  });
  /** Set while the Table is on screen with a draft: nothing it does is stored until Save. */
  const tableDraft = bulk ? draft.table : undefined;
  const inTableDraft = useRef(false);
  inTableDraft.current = tableDraft !== undefined;
  /** The Table's rows that stay: a deleted one is struck through until Save. */
  const tableLive = tableDraft?.rows.filter((row) => !tableDraft.rowMarks.get(row.id)?.deleted);

  // SPEC 14.5: reordering. The hooks it needs from the row motion and the incoming-plan rule come later in the
  // render, so they are handed over by ref.
  const markRowsRef = useRef<(options?: MarkOptions) => void>(() => undefined);
  const applyIncomingRef = useRef<(activities: PlanActivity[]) => void>(() => undefined);
  const freezeTimes = useRef(false);
  const movedRef = useRef<NonNullable<UseReorderParams['onMoved']>>(() => undefined);
  // A draft emptied by Undo or Cancel stored nothing: a saved step that went into it can be undone again.
  useEffect(() => {
    if (draft.count === 0) history.giveBack();
  }, [draft.count, history]);
  const reorder = useReorder({
    serviceKey: channelId,
    onMoved: (moves) => movedRef.current(moves),
    enabled: canEdit && !bulk && Boolean(actions),
    rows: draftRows,
    draft: { move: draft.move, leave: () => draft.ask(() => reorderHandle.current?.finish()) },
    serviceStartMinutes: plan.serviceStartMinutes,
    listRef,
    headerRef,
    rowRefs,
    markRows: (options) => markRowsRef.current(options),
    motion,
    wide: viewport.narrow === false,
    widthKnown: viewport.narrow !== undefined,
    announce: setAnnouncement,
    closeSwipe: swipe.close,
    initial: initial?.reorder,
    label: activityLabel,
  });
  reorderHandle.current = reorder;
  // Issue 543 / 645: the prep start is stored at once, beside the draft. Its pencil sits on the first timed
  // activity's start time (and in the empty state), hidden in the Table while changes wait for Save and while rows
  // are being moved; Cards' open editor asks first.
  const prep = usePrepStart({
    host: props.prep,
    channelId,
    start: plan.serviceStartMinutes,
    rows,
    globalTime: props.globalTime,
    pressable: canEdit && !(bulk && draft.dirty) && !reorder.active,
    settled: draft.ready && !draft.open,
    offline,
    live: running,
    history,
    busyRef,
    setBusy,
    ask: (action) => {
      if (!draft.elsewhere()) draft.ask(action);
    },
    refresh: () => actions?.refresh?.(),
    said: (message, undo) => setToast({ message, undo }),
    hush: () => setToast(null),
    refused: (message) => {
      fail(message);
      rowFailure();
    },
  });
  // Issue 543: a copy into this service is one step of the shared undo, and says so with its own Undo (M8).
  const copy = useCopyStep({
    copied: props.copied,
    client: props.copyUndo,
    plan,
    history,
    offline,
    busyRef,
    setBusy,
    table: () =>
      inTableDraft.current ? { open: () => inTableDraft.current, rows: draft.tableRowsNow, deleted: draft.deleted, resolve: (id) => draft.resolve(history.resolve(id)), busy: draft.busy, apply: draft.stepped } : undefined,
    refresh: () => {
      draft.clearSaved();
      actions?.refresh?.();
    },
    said: (message, undo) => setToast({ message, undo }),
    refused: (message) => {
      fail(message);
      rowFailure();
    },
  });
  // Issue 309: a reset replaces every activity, so the undo steps, the message and the editor that name one go.
  const resetPage = useResetPage({
    busyRef,
    setBusy,
    fieldSync: props.fieldSync,
    flushSaves: props.flushSaves,
    onReplaced: () => {
      setVisit(createVisit(channelId));
      setToast(null);
      setEditingId(null);
      draft.clearSaved();
    },
  });
  const { onDraftChange } = props;
  const unsaved = draft.open || prep.unsaved;
  useEffect(() => onDraftChange?.(unsaved), [onDraftChange, unsaved]);
  // A draft of moves and an open editor are never there together.
  useEffect(() => {
    if (reorder.active) setEditingId(null);
  }, [reorder.active]);
  // While a row is carried the start times are a preview, and the roll waits for the drop.
  freezeTimes.current = reorder.dragging;
  // 14.9: nothing re-renders under a finger, in a swiped row or while the order is being rearranged.
  const holding = swipe.holding || reorder.holding;
  const changes = useHeld(props.changes, holding);
  const editingBy = useHeld(props.editing, holding);
  // The route's awareness holds its "who changed what" toast while the order is being rearranged.
  useReportReordering(reorder.active);

  // T11: what is shown includes local values; structural writes keep working on `rows`.
  const { overlay, onRowsChange } = props;
  const shownRows = useMemo(() => (overlay ? overlay(draftRows) : draftRows), [overlay, draftRows]);
  useEffect(() => onRowsChange?.(rows), [onRowsChange, rows]);
  // Titles seen this visit, so a skipped step can name an activity that is gone.
  visit.titles.set(PREP_STEP.id, PREP_STEP.title);
  visit.titles.set(COPY_STEP.id, COPY_STEP.title);
  for (const row of tableLive ? [...shownRows, ...tableLive] : shownRows) visit.titles.set(row.id, activityLabel(row));
  for (const row of plan.activities) {
    const made = visit.added.get(row.id);
    if (made && !made.reloaded) visit.added.set(row.id, { versions: [...made.versions, row], reloaded: true });
  }

  // T21: the Earlier band and the campus time line of a running service (13.2), by planned times.
  const clock = live?.clock ?? null;
  const elapsed = running ? elapsedCount(shownRows, live?.schedule.dateKey ?? null, clock) : 0;
  const earlier = shownRows.slice(0, elapsed);
  // With Earlier hidden, the heading of the running section stays above the first activity shown (#255).
  const pinned = hideEarlier ? foldedHeadingIndex(shownRows, elapsed) : -1;

  // SPEC 14.3: rows keep their identity across a change and move, appear and leave with springs. This
  // layout effect must come after the reading-position ones above: it measures where rows ended up.
  const { mark: markRows, remote: markRemote } = useRowMotion(listRef, elapsed, { freezeTimes });
  markRowsRef.current = markRows;
  // An open row that is no longer on the page must not keep holding updates.
  const { prune } = swipe;
  useEffect(() => {
    prune(new Set(bulk ? [] : shownRows.filter((_, index) => !hideEarlier || index >= elapsed || index === pinned).map((row) => row.id)));
  }, [prune, bulk, hideEarlier, shownRows, elapsed, pinned]);
  /** Rock's order is not the one on screen, as it said to a step of Undo or Redo: the next plan clears it. */
  const outdatedRows = useRef(false);
  const applyIncoming = (activities: PlanActivity[]) => {
    outdatedRows.current = false;
    if (awareness) {
      // The reader's place is read from the rows on screen now, as late as possible.
      const onScreen = Array.from(rowRefs.current, ([id, el]) => ({ id, el: el.closest('li') }))
        .filter((row) => row.el)
        .sort((a, b) => a.el!.getBoundingClientRect().top - b.el!.getBoundingClientRect().top);
      reloadAnchor.current = captureReadingAnchor(onScreen, headerRef.current?.getBoundingClientRect().bottom ?? 0);
    }
    markRemote();
    setRows(activities);
  };
  applyIncomingRef.current = applyIncoming;
  const { admit } = reorder;
  useEffect(() => {
    if (swipe.holding || appliedPlan.current === plan.activities) return;
    // 14.5, 14.9: under a drag it waits.
    if (admit() === 'hold') return;
    const was = appliedRead.current;
    appliedPlan.current = plan.activities;
    appliedRead.current = plan;
    if (was.channelId === plan.channelId && was.loadedAt === plan.loadedAt && was.serviceStartMinutes !== plan.serviceStartMinutes) {
      // The same read with a prep start stored since (issue 543): the rows may hold later writes, so only times move.
      const outdated = outdatedRows.current;
      applyIncomingRef.current(retime(rowsRef.current, plan.serviceStartMinutes));
      outdatedRows.current = outdated;
      return;
    }
    applyIncomingRef.current(plan.activities);
    // The rows change with the plan's activities: the rest of the plan is read with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.activities, swipe.holding, admit, reorder.dragging]);

  useEffect(() => {
    const row = reveal && rowRefs.current.get(reveal.id)?.closest('li');
    if (!reveal || !row) return;
    const box = row.getBoundingClientRect();
    if (box.top < (headerRef.current?.getBoundingClientRect().bottom ?? 0) || box.bottom > window.innerHeight) scrollToRow(reveal.id);
    // Only when an Undo or Redo asks; the rows it changed are rendered by then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  /** Scrolls an activity's row to just under the sticky header. False when the row is not on the page. */
  const scrollToRow = (id: number): boolean => {
    const row = rowRefs.current.get(id)?.closest('li');
    if (!row) return false;
    const header = headerRef.current?.offsetHeight ?? 0;
    window.scrollTo(0, Math.max(0, row.getBoundingClientRect().top + window.scrollY - header - REVEAL_GAP));
    return true;
  };

  // Issue 342: the editor belongs to the view that opened it. Compare turning on or off closes it, so
  // its Close never lands in another view, and others no longer see the activity claimed.
  const wasComparing = useRef(comparing);
  useEffect(() => {
    if (wasComparing.current === comparing) return;
    wasComparing.current = comparing;
    setEditingId(null);
  }, [comparing]);
  /** The compare time link that opened the editor over compare: focus goes back to it on Close. */
  const editorOpener = useRef<HTMLElement | null>(null);

  // An activity's time in this service's own compare column leaves compare at that activity.
  const revealId = useRef<number | null>(null);
  useLayoutEffect(() => {
    const id = revealId.current;
    if (comparing || id === null) return;
    revealId.current = null;
    scrollToRow(id);
    // Only when compare closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparing]);

  // Issue 330: Back to compare. A compare left by an Edit icon or a time is remembered with its history
  // entry; arriving at that entry (a Back from the service it opened, or the browser's Back) puts it back:
  // the same services toggled on, then, once they are read, the same scroll, focus on the control that left
  // it, an announcement and, when a time was pressed, "You were here" on that band for 4 seconds.
  const [here, setHere] = useState<{ channelId: number; activityId: number } | null>(null);
  const [returnSay, setReturnSay] = useState('');
  useLayoutEffect(() => {
    if (readFirst) return;
    const entry = compareToRestore(channelId);
    if (entry) restoreCompare(entry);
    // On arrival only; a Back within this service is onHistoryStep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const compareSlots = compare?.slots;
  const stopScroll = useRef<(() => void) | null>(null);
  useEffect(() => () => stopScroll.current?.(), []);
  useEffect(() => {
    const entry = pendingReturn.current;
    if (!entry || !compareSlots || compareSlots.length < 2 || compareSlots.some((slot) => slot.status === 'loading')) return;
    pendingReturn.current = null;
    setHere(entry.at ? { channelId: entry.at.channelId, activityId: entry.at.activityId } : null);
    setReturnSay(backInCompareText(entry));
    // Focus goes back into compare, to the control that left it, without moving the page.
    const control = entry.control ? document.querySelector<HTMLElement>(`[data-cmp-return="${CSS.escape(entry.control)}"]`) : null;
    (control ?? document.querySelector<HTMLElement>('.v3-ws-cmp-body'))?.focus({ preventScroll: true });
    stopScroll.current?.();
    stopScroll.current = restoreScroll(entry.scrollY);
  }, [compareSlots]);
  useEffect(() => {
    if (!here) return;
    const timer = window.setTimeout(() => setHere(null), HERE_MS);
    return () => window.clearTimeout(timer);
  }, [here]);
  // Once that compare is closed, its entry stops restoring it, so a reload opens the timeline.
  const wasComparingMark = useRef(comparing);
  useEffect(() => {
    if (wasComparingMark.current && !comparing) {
      clearCompareMark();
      setHere(null);
      setReturnSay('');
    }
    wasComparingMark.current = comparing;
  }, [comparing]);

  // Leaving Bulk edit returns to where the timeline was read.
  const wasBulk = useRef(bulk);
  useLayoutEffect(() => {
    if (wasBulk.current && !bulk) window.scrollTo(0, timelineY.current);
    wasBulk.current = bulk;
  }, [bulk]);

  // A running service opens at the campus time line, with one earlier activity in view (to the
  // Earlier row when the band is folded). On open only: Edit, views and layouts never move it.
  const picked = props.picked;
  useLayoutEffect(() => {
    if (carried) {
      carry!.taken = null;
      if (carried.focus !== undefined) rowRefs.current.get(carried.focus)?.focus({ preventScroll: true });
      // Fresh data in place of the saved copy is no new open: the reader stays where they were, at the top
      // too, so neither the time line nor the picker moves the page. Only a compare link's activity does.
      const { anchor } = carried;
      // An activity that has gone since its link was made leaves the reader where they were.
      const found = props.focusActivityId !== undefined && scrollToRow(props.focusActivityId);
      if (!found && anchor) restoreReadingAnchor(anchor, rowRefs.current.get(anchor.id)?.closest('li'), (dy) => window.scrollBy(0, dy));
      return;
    }
    // A link from compare opens at its activity, whatever the phase.
    if (props.focusActivityId !== undefined && scrollToRow(props.focusActivityId)) return;
    // Issue 670: a switch from another service of the day stays at the same activity, or as far down the page.
    const place = placeFor(channelId);
    if (place && !bulk) {
      const at = place.cards ? findRow(rows, place.cards.row) : -1;
      const row = at < 0 ? null : rowRefs.current.get(rows[at].id)?.closest('li');
      if (place.cards && row) window.scrollBy(0, row.getBoundingClientRect().top - place.cards.top);
      return;
    }
    const line = running ? (hideEarlier ? earlierRef.current : nowRef.current) : null;
    if (line) {
      const header = headerRef.current?.offsetHeight ?? 0;
      window.scrollTo(0, Math.max(0, line.getBoundingClientRect().top + window.scrollY - header - (hideEarlier ? 0 : ONE_EARLIER_ROW)));
    } else if (picked) {
      window.scrollTo(0, 0);
    }
    if (picked) headerRef.current?.querySelector<HTMLElement>('.v3-ws-pick')?.focus();
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const view = teamView(viewId);
  // A Global runsheet is read on the viewer's clock: planned times shift, and so does the campus clock.
  const globalTime = props.globalTime;
  const shift = globalTime?.shiftMinutes ?? 0;
  const campusName = globalTime?.campusName ?? live?.schedule.campusName ?? props.campus;
  // SPEC 14.8: the tip line and the peek, once for each person, on a touch layout, never during a running service.
  const hint = useActivitiesHint({
    personId: props.personId ?? personFromRoute,
    // Without a person the one showing cannot be remembered, so there is no hint (fixtures show it with `tip`).
    ready: viewport.narrow !== undefined && (props.personId ?? personFromRoute) !== undefined,
    facts: () => ({
      touchLayout: viewport.narrow === true || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches),
      overlayOpen: editingId !== null || confirmDelete !== null || sections.ask !== null,
      reordering: reorder.active,
      serviceRunning: running,
      roleHasGesture: canEdit && !bulk,
      hasEligibleRow: rows.length > 0,
      mode: motion.mode,
    }),
    listRef,
    headerRef,
    openRow: swipe.set,
    hasEditSide: Boolean(renderEditor),
    initialTip: initial?.tip,
  });
  // T22: what the bulk grid needs from this visit.
  // A running service shows the time row from its start, before the first row while none is past (C12).
  // With a draft its times are read from the Table's rows, and the deleted ones are counted over.
  const gridElapsed = tableLive ? (running ? elapsedCount(tableLive, live?.schedule.dateKey ?? null, clock) : 0) : elapsed;
  const gridBefore = tableDraft && tableLive ? (gridElapsed < tableLive.length ? tableDraft.rows.indexOf(tableLive[gridElapsed]) : tableDraft.rows.length) : elapsed;
  const gridNow = running && clock ? gridTimeLine(clock.minutes + shift, campusName ?? '', gridElapsed > 0) : null;
  const gridPlace = useRef<(() => GridPlace | null) | null>(null);
  const gridContext = useMemo<BulkGridContextValue>(
    () => ({ view: viewId, now: gridNow ? { before: gridBefore, text: gridNow } : null, shift, offline, history, setTools, zoom, place: gridPlace, channelId }),
    [viewId, gridNow, gridBefore, shift, offline, history, zoom, channelId],
  );
  // Undo and Redo, in the bar and on the keys, for Timeline and Bulk edit (issue 307). Compare has neither
  // (review of #399), and nor does reordering, which keeps its own Undo.
  const historyShown = !comparing && !reorder.active && (bulk ? !viewer : canEdit);
  const announce = (text: string) => setAnnouncement((current) => (current === text ? text + String.fromCharCode(160) : text));
  const titleOf = (id: number) => visit.titles.get(history.resolve(id)) ?? visit.titles.get(id);
  /** Says how a press of Undo or Redo ended: what was applied, what was skipped, or what it waits for. */
  const report = (walk: HistoryWalk, way: 'undo' | 'redo') => {
    draft.clearSaved();
    // Prep is stored at once in the Table too: its step is not one an emptied draft gives back.
    if (walk.applied?.id === PREP_STEP.id) history.keepLent();
    const skipped = walk.skipped.map((step) => (step.about?.id === COPY_STEP.id ? copy.skippedWords() : skippedMessage(step, step.about && titleOf(step.about.id))));
    // A row change Rock refused has said why already.
    if (walk.outcome === 'later' && !rowFailed.current) skipped.push('Waiting for the last change to finish. Try again.');
    if (skipped.length > 0) setToast((current) => ({ message: skipped.join(' '), undo: current?.undo }));
    if (walk.outcome !== 'done') return;
    const done = way === 'undo' ? 'Undone' : 'Redone';
    const title = walk.applied && titleOf(walk.applied.id);
    announce(title ? `${done}: ${title}` : done);
    if (walk.applied) setReveal({ id: history.resolve(walk.applied.id) });
  };
  refusedRef.current = ({ way, id, field, kept, changed, error }) => {
    // A save answering after the service changed says nothing on the other one.
    if (channelRef.current !== visit.channelId) return;
    if (changed) return fail(skippedMessage({ about: { id, field: fieldName(plan.columns, field) }, reason: 'changed' }, titleOf(id)));
    // The row may still show the undone title when this is said: the one it keeps names it.
    const title = field === TITLE_FIELD_KEY ? kept : titleOf(id);
    const what = title ? `"${title}"` : 'a change';
    fail(`Could not ${way} ${what} (${fieldName(plan.columns, field)}). ${error ?? 'Rock refused it.'}`);
  };
  const editorIsSheet = () =>
    announcedId !== null && !(typeof window.matchMedia === 'function' && window.matchMedia(`(min-width: ${COLUMN_MIN_WIDTH}px)`).matches);
  // Runsheet 542: in Cards a step is stored at once. Offline it would wait and then go without a press.
  const stepsWait = (offline && !tableDraft) || resetPage.running;
  const steps = useBulkUndo(history, bulk ? tools : null, historyShown, report, {
    page: !bulk,
    draft: tableDraft ? draft.steps : null,
    // The draft is another tab's: a step would change nothing here, and the person is told so.
    refused: () => tableDraft !== undefined && draft.elsewhere(),
    // Inside a draft editor the keys undo typing only (D2).
    blocked: () => stepsWait || keysCovered() || editorIsSheet() || Boolean(applyDay?.isOpen()) || Boolean(document.activeElement?.closest('.v3-ed')),
  });
  const tableUndo = stepsWait ? { ...steps, canUndo: false, canRedo: false } : steps;
  const changeByItem = useMemo(() => {
    const map = new Map<number, WorkspaceChange>();
    for (const change of changes?.items ?? []) if (change.itemId !== undefined && !map.has(change.itemId)) map.set(change.itemId, change);
    return map;
  }, [changes]);

  const captureAnchor = () =>
    captureReadingAnchor(
      rows.map((row) => ({ id: row.id, el: rowRefs.current.get(row.id)?.closest('li') })),
      headerRef.current?.getBoundingClientRect().bottom ?? 0,
    );

  // Issue 670: where the person is, for the service of the day they switch to. A saved copy hands it to the fresh one.
  const readPlace = (): Place => {
    const anchor = bulk || window.scrollY <= 0 ? null : captureAnchor();
    const row = anchor && rowName(rows, anchor.id);
    return { layout: bulk && !comparing ? 'bulk' : 'timeline', team: viewId, zoom, cards: anchor && row ? { row, top: anchor.top } : null, table: bulk && !comparing ? (gridPlace.current?.() ?? null) : null };
  };
  const readPlaceRef = useRef(readPlace);
  readPlaceRef.current = readPlace;
  const savedCopy = props.saved !== undefined;
  useLayoutEffect(() => (savedCopy ? undefined : trackPlace(channelId, () => readPlaceRef.current())), [channelId, savedCopy]);

  if (props.saved && carry) {
    carry.read = () => ({
      channelId: plan.channelId,
      expanded: [...expanded],
      disclosures: [...disclosures],
      view: viewId,
      anchor: window.scrollY > 0 ? captureAnchor() : null,
      focus: [...rowRefs.current].find(([, el]) => el === document.activeElement)?.[0],
    });
  }

  const changeView = (next: TeamViewId) => {
    if (next === viewId) return;
    pendingAnchor.current = captureAnchor();
    markRows();
    setViewId(next);
  };

  const showLayout = (next: WorkspaceLayout) => {
    if (next === 'bulk' && !bulk) timelineY.current = window.scrollY;
    // A compare an address named is still waiting for the service list: choosing a layout cancels it (issue 336).
    cancelRestore();
    if (compare?.settling) compare.clear();
    props.onLayoutChange?.(next);
  };
  /** The draft opening the view its changes are in (runsheet 542). */
  const showDraftView = (next: WorkspaceLayout) => {
    if ((next === 'bulk') !== bulk) keepDraft();
    showLayout(next);
  };
  openTableRef.current = () => {
    // Compare stands in place of the Table, and of its bar.
    if (comparing) {
      // Also where the Table lies under Compare: leaving Compare for the draft is not asked about.
      keepDraft();
      compare?.clear();
    }
    showDraftView('bulk');
  };
  openCardsRef.current = () => showDraftView('timeline');
  const changeLayout = (next: WorkspaceLayout) => {
    if (!plan.canEdit) return showLayout(next);
    draft.ask(() => {
      if (comparing) compare?.clear();
      showLayout(next);
    });
  };
  // With a draft, a compare toggle asks first. While it is unsaved the view buttons leave compare through changeLayout.
  const barCompare: CompareSet | undefined =
    compare && plan.canEdit
      ? { ...compare, toggle: (id) => draft.ask(() => compare.toggle(id)), clear: () => (draft.dirty ? undefined : compare.clear()) }
      : compare;

  // Issue 520: the Table view draws the header inside the table's scroller, so moving to or from it (a view button, a
  // compare toggle) mounts the header anew. A control of the header that had the focus gets it back on the new one.
  const inGrid = bulk && !comparing && !(viewer && rows.length === 0);
  const wasInGrid = useRef(inGrid);
  const heldControl = useRef<string | null>(null);
  // Read while rendering: the old header is still on screen, and is gone by the time an effect runs.
  if (wasInGrid.current !== inGrid) {
    const active = document.activeElement;
    heldControl.current = active && headerRef.current?.contains(active) ? controlName(active) : null;
  }
  useLayoutEffect(() => {
    if (wasInGrid.current === inGrid) return;
    wasInGrid.current = inGrid;
    const name = heldControl.current;
    if (name === null || document.activeElement !== document.body) return;
    const controls = headerRef.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? [];
    Array.from(controls).find((el) => controlName(el) === name)?.focus({ preventScroll: true });
  });

  // T21: Edit is one tap with no dialog; the timeline keeps its shape and the reader's place, and
  // focus stays on the same spot, now Finish editing.
  const startEditing = () => {
    pendingAnchor.current = captureAnchor();
    focusToggle.current = true;
    live?.setEditing(true);
    setAnnouncement(EDITING_ON);
  };

  // Finish editing returns to reading, after asking about unsaved changes. Bulk edit returns to the timeline.
  const finishEditing = () => draft.ask(finishNow);
  const finishNow = () => {
    if (!bulk) pendingAnchor.current = captureAnchor();
    focusToggle.current = true;
    live?.setEditing(false);
    setEditingId(null);
    // Finishing drops a compare an address named that still waits for its service list, as a layout choice does (issue 336).
    cancelRestore();
    compare?.clear();
    if (props.layout === 'bulk') props.onLayoutChange?.('timeline');
    setToast({ message: EDITING_OFF });
    setAnnouncement(EDITING_OFF);
  };

  // A step of Undo still on its way is sent before changing services. Choosing the open service can still turn an
  // automatic fallback into an explicit selection, without resetting its edit visit.
  const pickService = (id: number) => {
    const pick = () => {
      if (id !== plan.channelId) props.flushSaves?.();
      props.onPickService?.(id);
    };
    // A service of this day: the draft waits here (issue 670).
    if (id === plan.channelId || (props.draft?.keep && switchesTo(channelId, serviceAddress(id)))) pick();
    else draft.ask(pick);
  };

  const toggle = (id: number) => {
    markRows({ opened: expanded.has(id) ? undefined : id });
    setExpanded((prev) => toggled(prev, id));
  };
  const toggleDisclosure = (key: 'roles' | 'notes') => {
    markRows();
    setDisclosures((prev) => toggled(prev, key));
  };

  /** An action of yours changes the rows: they move, appear or leave with springs (C12). */
  const apply = (update: (prev: PlanActivity[]) => PlanActivity[], options?: MarkOptions) => {
    markRows(options);
    // Writes that follow at once (the moves of one drag) read the rows as this one left them.
    rowsRef.current = retime(update(rowsRef.current), plan.serviceStartMinutes);
    setRows((prev) => retime(update(prev), plan.serviceStartMinutes));
  };

  /** Says a write failed. A pending Undo stays offered. */
  const fail = (message: string) => setToast((current) => ({ message, undo: current?.undo }));

  /** A write failed and said why, for the moment the step of Undo that asked for it reports. */
  const rowFailed = useRef(false);
  const rowFailure = () => {
    rowFailed.current = true;
    window.setTimeout(() => {
      rowFailed.current = false;
    }, 0);
  };

  /**
   * Runs one structural write. A refusal leaves the plan as it was and says so. A thrown call may
   * have reached Rock, so the plan reloads before the planner tries again. A row change of Bulk edit
   * or of an undo step (`row`) reloads after a refusal too (issue 351), so the table shows what Rock holds.
   * `unconfirmed` runs when no answer came, for a restore or a move that can be settled later: its Undo stays. An answer for a service
   * that is no longer open is dropped. `change` names what is written: a later try of it knows that an earlier one may be stored.
   */
  const write = async (
    work: () => Promise<{ status: string; reason?: string; error?: string }>,
    failText: string,
    { change, row = false, unconfirmed, conflict }: { change: string; row?: boolean; unconfirmed?: () => void; conflict?: () => void },
  ) => {
    if (!actions || busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    const channel = channelRef.current;
    const { unanswered } = visit;
    try {
      const result = await work();
      if (result.reason === 'rock-error') unanswered.add(change);
      // Refused for the sign-in, it says nothing of an earlier try.
      else if (result.reason !== 'unauthorized') unanswered.delete(change);
      if (channelRef.current !== channel) return null;
      if (result.status !== 'saved') {
        // A caller that takes the conflict has its own words for it.
        if (conflict && result.reason === 'conflict') conflict();
        else {
          fail(`${failText} ${result.error ?? 'Nothing was changed.'}`);
          rowFailure();
        }
        if (row || result.reason === 'conflict') actions.refresh?.();
        return null;
      }
      return result;
    } catch (error) {
      const outdated = reportActionError(error);
      if (!outdated) unanswered.add(change);
      if (channelRef.current !== channel) return null;
      if (outdated) {
        fail(`${failText} ${unanswered.has(change) ? OUTDATED_UNSURE : OUTDATED_CHANGE}`);
        rowFailure();
        return null;
      }
      unconfirmed?.();
      fail(`${failText} ${unconfirmed ? 'It could not be confirmed.' : 'It may not have saved.'} Reloading from Rock.`);
      rowFailure();
      actions.refresh?.();
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const label = (activity: PlanActivity) => activity.titleText || 'Untitled activity';

  /** With a draft, a new activity is a row of the draft, open in the editor: nothing is sent until Save. */
  const addDraft = (afterItemId: number | null, values: () => Record<string, string>, copyOf?: number) => {
    // The rows down to its place, nearest first: a Discard on the way takes a new row out of them.
    const at = draftRows.findIndex((row) => row.id === afterItemId);
    const above = draftRows.slice(0, at + 1).map((row) => row.id).reverse();
    draft.ask(() => {
      const id = draft.addRow(above, values());
      if (id === null) return;
      // The rows as they stand now: the new one springs in, a copy out from under its source (C12).
      markRows(copyOf === undefined ? undefined : { copy: { id, of: copyOf } });
      setEditingId(id);
    });
  };

  /** Every value of a row, as it reads over `snapshot`. */
  const valuesOf = (row: PlanActivity, snapshot: FieldSyncSnapshot): Record<string, string> => {
    const source = { snapshot, columns: plan.columns, songs: cells.current.songs };
    const keys = [
      TITLE_FIELD_KEY,
      DURATION_FIELD_KEY,
      SONG_FIELD_KEY,
      ...(plan.songKeysEnabled ? [SONG_KEYS_FIELD_KEY] : []),
      ...plan.columns.map((column) => column.key),
      ...(row.section ? [SECTION_FIELD_KEY] : []),
    ];
    return Object.fromEntries(keys.map((key) => [key, cellValue(row, key, source)]));
  };

  /** A row's values as they read now, for its copy. */
  const copyValues = (itemId: number): Record<string, string> => {
    const row = rowsRef.current.find((one) => one.id === itemId);
    if (!row) return {};
    const snapshot = cells.current.fieldSync?.getSnapshot() ?? NO_EDITS;
    const values = valuesOf(row, snapshot);
    if (row.unpickedMusic && !values[SONG_FIELD_KEY] && !snapshot.entries.has(fieldKey(itemId, SONG_FIELD_KEY))) values[SONG_FIELD_KEY] = UNPICKED_SONG;
    return values;
  };

  const addAfter = (afterItemId: number | null) => {
    if (tableDraft) return void tableDraft.add(afterItemId);
    addDraft(afterItemId, () => ({ [TITLE_FIELD_KEY]: titleToStored(NEW_ACTIVITY_TITLE), [DURATION_FIELD_KEY]: String(NEW_ACTIVITY_MINUTES) }));
  };

  /** A new section is a change of the draft too, open in the editor: nothing is sent until Save. */
  const addSection = (before: number | null) =>
    draft.ask(() => {
      const id = draft.addSection(before);
      if (id === null) return;
      markRows();
      setEditingId(id);
    });

  /**
   * Convert to section, or Section timing: the sheet, which stores at once. A draft that holds a time it could
   * write is saved or discarded first, so the two never cross.
   */
  const openSheet = (id: number, mode: 'convert' | 'timing') => {
    const open = () => (mode === 'convert' ? sections.convert(id) : sections.timing(id));
    // A section not saved yet writes its own set time into the draft and nothing else: nothing can cross.
    if (id < 0) return open();
    const written = new Set([id, ...rowsUnder(rows, rows.findIndex((row) => row.id === id)).map((row) => row.id)]);
    if (draft.writes(written)) draft.ask(open);
    else open();
  };

  /** Convert to activity opens the editor on the change, unsaved: until its Save the row stays a section. */
  const toActivity = (id: number) => {
    const open = () => {
      setEditingId(id);
      draft.toActivity(id);
    };
    // The editor already on this row keeps what is typed there.
    if (editingId === id) open();
    else draft.ask(open);
  };

  /**
   * Keeps what an activity shows as it is taken out, values still on this device included, so bringing it back
   * shows and saves all of them.
   */
  const keepRemoved = (snapshot: ActivitySnapshot, activity: PlanActivity) => {
    visit.removed.set(snapshot, keptValues(activity, props.fieldSync?.getSnapshot(), plan));
    // A restore that got no answer may have made this activity. Its step then knows it by this id, so it
    // never makes a second one once this one has been taken out and brought back.
    for (const { unanswered, before, from } of visit.restores.values()) {
      if (unanswered && !before.has(activity.id) && activity.fields[TITLE_FIELD_KEY] === from.fields[TITLE_FIELD_KEY]) history.alias(history.resolve(from.id), activity.id);
    }
  };

  /** An activity as Rock is known to hold it, for its delete: one someone else has changed since stays. */
  const asKnown = (activity: PlanActivity) => fieldsOf(plan, heldValues(activity, cells.current.fieldSync?.getSnapshot(), plan));

  /** Notes how an activity this visit puts in reads, so a step never takes out one someone else has worked on since. */
  const noteAdded = (id: number, ...versions: PlanActivity[]) => visit.added.set(id, { versions, reloaded: false });
  const untouched = (id: number) => {
    const made = visit.added.get(id);
    const activity = rowsRef.current.find((row) => row.id === id);
    if (!made || !activity) return true;
    const { fieldSync, columns, songs: named } = cells.current;
    const snapshot = fieldSync?.getSnapshot() ?? NO_EDITS;
    return sameSection(activity, made.versions) && readsAsOneOf(activity, made.versions, { snapshot, columns, songs: named });
  };

  /** Takes an activity out without asking and says nothing: an undo of an add, or a redo of a delete. Null when it did not go. */
  const dropRow = async (id: number): Promise<ActivitySnapshot | null> => {
    const activity = rowsRef.current.find((row) => row.id === id);
    if (!activity) return null;
    const result = await write(() => actions!.deleteActivity({ itemId: id, baseFields: asKnown(activity) }), `Could not take out "${label(activity)}".`, { change: `delete ${id}`, row: true });
    if (!result || !('restore' in result)) return null;
    draft.dropRow(id);
    const snapshot = result.restore as ActivitySnapshot;
    keepRemoved(snapshot, activity);
    apply((prev) => prev.filter((row) => row.id !== id));
    setEditingId((current) => (current === id ? null : current));
    actions?.refresh?.();
    return snapshot;
  };

  /** Puts a deleted activity back where it was. Its new id, or null when it did not go. */
  const bringBack = async (snapshot: ActivitySnapshot): Promise<number | null> => {
    const removed = visit.removed.get(snapshot);
    if (!removed) return null;
    const name = label(removed.activity);
    // One key until the activity is back: sent again, it finds the activity the first call made. A call with no
    // answer, or a Rock error, may still be writing, so nothing more is sent for a while.
    const attempt = visit.restores.get(snapshot) ?? { key: newOpId(), heldUntil: 0, before: new Set(rowsRef.current.map((row) => row.id)), from: removed.activity };
    visit.restores.set(snapshot, attempt);
    if (Date.now() < attempt.heldUntil) {
      rowFailure();
      fail(`Still checking whether "${name}" came back. Try Undo again in a few seconds.`);
      return null;
    }
    const hold = () => (attempt.heldUntil = Date.now() + RESTORE_HOLD_MS);
    const result = await write(
      async () => {
        const answer = await actions!.restoreActivity({ snapshot, requestKey: attempt.key });
        if (answer.status === 'failed' && answer.reason === 'rock-error') hold();
        return answer;
      },
      `Could not bring back "${name}".`,
      {
        change: `restore ${attempt.key}`,
        unconfirmed: () => {
          attempt.unanswered = true;
          hold();
        },
      },
    );
    if (!result || !('itemId' in result)) return null;
    visit.restores.delete(snapshot);
    const id = result.itemId as number;
    const restored = { ...removed.activity, id };
    // It reads as it was, with or without the values still to be saved. What it read as before it was taken out
    // still counts, for the steps behind this one that put those values back.
    noteAdded(id, ...(visit.added.get(removed.activity.id)?.versions ?? []), restored, { ...restored, fields: { ...restored.fields, ...Object.fromEntries(removed.unsaved.map((entry) => [entry.field, entry.value])) } });
    apply((prev) => {
      if (has(prev, id)) return prev;
      const after = snapshot.afterItemId;
      if (after !== null && prev.some((row) => row.id === after)) return insertAfter(prev, after, restored);
      const at = Math.min(Math.max(snapshot.position, 0), prev.length);
      return [...prev.slice(0, at), restored, ...prev.slice(at)];
    });
    // What Rock did not hold yet is saved on the restored activity, by the field save.
    for (const { field, value, base } of removed.unsaved) props.fieldSync?.edit(id, field, value, base);
    if (focusRestored.current) pendingFocus.current = id;
    actions?.refresh?.();
    return id;
  };
  /** Moves an activity past all of `passing` for a step of Undo or Redo, or one place without it. */
  const moveRow = async ({ itemId, direction, passing }: Parameters<BulkRowOperations['moveRow']>[0]) => {
    const activity = rowsRef.current.find((row) => row.id === itemId);
    const beside = neighbourId(rowsRef.current, itemId, direction);
    if (!activity || beside === undefined) return false;
    const past = passing ?? [beside];
    let changed = false;
    const result = await write(() => actions!.moveActivity({ itemId, direction, ...(passing && { passing, whole: true }) }), `Could not move "${label(activity)}".`, {
      row: true,
      change: `move ${itemId}`,
      // No answer: it may be stored, so the step waits for the reload and reads Rock's order (issue 467).
      unconfirmed:
        passing &&
        (() => {
          outdatedRows.current = true;
        }),
      // The step's own "changed since" message is the one the person reads.
      conflict:
        passing &&
        (() => {
          changed = true;
          outdatedRows.current = true;
          // The steps behind this one wait for the reload, without "Waiting for the last change".
          rowFailure();
        }),
    });
    if (!result) return changed ? 'changed' : false;
    apply((prev) =>
      past.every((id, i) => neighbourId(prev, past[i - 1] ?? itemId, direction) === id)
        ? past.reduce<PlanActivity[]>((moved) => moveLocal(moved, itemId, direction), prev)
        : prev,
    );
    actions?.refresh?.();
    return true;
  };

  // A draft's Save stored something: the rows take it, and Undo can step back what was saved.
  storedRef.current = (before, result, seen) => {
    const held = rowsRef.current;
    const merged = takeAnswer({ ...plan, activities: held }, before, result).plan.activities;
    const { fieldSync } = cells.current;
    const snapshot = seen ?? fieldSync?.getSnapshot() ?? NO_EDITS;
    apply(() => merged);
    // A Save that stored nothing leaves the step only lent: a Cancel then gives it back (issue 543).
    if (result.changes.length > 0 || Object.keys(result.newIds).length > 0 || result.items.some((item) => item.state !== 'not-stored' && item.state !== 'review')) history.keepLent();
    history.seal();
    // Runsheet 255: each section change is one step, sent back and again through applySectionChange as Cards' own.
    const changed = storedSections(before, result, held, merged);
    const inSection = new Set(changed.flatMap((one) => one.forward.fields.map((cell) => fieldKey(cell.itemId, cell.field))));
    const headingIds = new Set(changed.flatMap((one) => one.headingId ?? []));
    // Undo takes the newest step first, and each needs the rows as the steps recorded after it leave them: typed
    // values are recorded first, then the section changes, the rows taken out, the moves, and the rows made last.
    if (fieldSync) {
      recordSavedFieldChanges({
        history,
        result,
        held,
        merged,
        inSection,
        snapshot,
        columns: plan.columns,
        songs,
        read: () => ({
          rows: rowsRef.current,
          columns: plan.columns,
          fieldSync,
          inTableDraft: inTableDraft.current,
          draftWriteBatch: (writes) => draftStep.current.writeBatch(writes),
        }),
        refused: (step) => refusedRef.current(step),
      });
    }
    for (const one of changed) sections.record(one.id, one.forward, one.back, one.headingId);
    const gone = result.changes.flatMap((change) => {
      if (change.kind !== 'deleted' || headingIds.has(change.itemId)) return [];
      const at = held.findIndex((row) => row.id === change.itemId);
      return at < 0 ? [] : [{ ...change, at }];
    });
    // The lowest first: the top one comes back first, so each finds the rows that were above it.
    for (const { itemId, restore: answered, at } of gone.sort((a, b) => b.at - a.at)) {
      const { siblingKey } = held[at]!;
      // A delete found stored by a second send is told from the draft, which does not hold the row's link to the
      // day's other services.
      const linked = !siblingKey || answered.attributeValues[SIBLINGKEY_ATTRIBUTE_KEY];
      const restore = linked ? answered : { ...answered, attributeValues: { ...answered.attributeValues, [SIBLINGKEY_ATTRIBUTE_KEY]: siblingKey } };
      keepRemoved(restore, held[at]!);
      commands?.removed(itemId, restore);
    }
    // Moves made in the reordering state are its own record, made as it ends (useReorder's onMoved).
    if (!(reorderHandle.current?.active && reorderHandle.current.canUndo)) {
      const stored = new Set(result.items.flatMap((item) => (item.target.kind === 'move' && item.state === 'stored' ? [item.target.itemId] : [])));
      for (const move of movesBetween(held.map((row) => row.id), merged.map((row) => row.id), stored)) {
        commands?.moved(move.id, move.direction, move.passed);
      }
    }
    for (const change of result.changes) {
      if (change.kind !== 'made') continue;
      const row = merged.find((one) => one.id === change.itemId);
      if (!row) continue;
      noteAdded(change.itemId, row);
      // A heading a section change added is taken out by that change's step.
      if (!headingIds.has(change.itemId)) commands?.added(change.itemId);
    }
    actions?.refresh?.();
  };

  // Runsheet 542: with the Table's draft on screen a step of Undo changes the draft, and sends nothing.
  const liveNow = () => draft.tableRowsNow().filter((row) => !draft.deleted(row.id));
  const rowNow = (id: number) => liveNow().find((row) => row.id === id);
  draftStep.current = {
    write: (id, key, value) => {
      if (!tableDraft || !rowNow(id)) return false;
      // A step of its own in the draft, apart from any typing around it.
      tableDraft.seal();
      tableDraft.set(id, key, value);
      tableDraft.seal();
      return true;
    },
    writeBatch: (writes) => {
      if (!tableDraft || writes.some(([id]) => !rowNow(id))) return false;
      draft.setBatch(writes);
      return true;
    },
    holds: (id, key, expected) => {
      const row = rowNow(id);
      if (!row) return 'gone';
      return sameFor(plan, key)(storedValue(row, key, detailColumnKey(plan.columns)), expected) || 'changed';
    },
  };
  /** Whether a heading still has the title and set time its removal expects. */
  const holdsStill = ({ itemId, title, section }: SectionRemoval) => {
    const row = rowNow(itemId)!;
    const now = (field: string) => storedValue(row, field, detailColumnKey(plan.columns));
    return fieldValuesEqual('title', now(TITLE_FIELD_KEY), title) && fieldValuesEqual('section', now(SECTION_FIELD_KEY), section);
  };
  const draftSectionStep = ({ fields, insert, remove }: SectionChange): StepResult => {
    for (const { itemId, field, baseValue } of fields) {
      const row = rowNow(itemId);
      if (!row) return 'gone';
      if (!fieldValuesEqual(field === SECTION_FIELD_KEY ? 'section' : 'duration', storedValue(row, field, detailColumnKey(plan.columns)), baseValue)) return 'changed';
    }
    // As the server does, a heading someone has already deleted counts as taken out. A renamed or retimed one stays.
    const taken = remove && rowNow(remove.itemId) ? remove : undefined;
    if (taken && !(untouched(taken.itemId) && holdsStill(taken))) return 'changed';
    return draft.section({ fields, insert, remove: taken }) || 'changed';
  };
  const draftOps: Pick<BulkRowOperations, 'insertRow' | 'moveRow' | 'deleteRow' | 'restoreRow' | 'hasRow' | 'neighbour' | 'untouched'> = {
    insertRow: async ({ afterItemId }) => tableDraft?.add(afterItemId) ?? null,
    moveRow: async ({ itemId, direction, passing }) => {
      const all = draft.tableRowsNow();
      const live = liveNow();
      const at = live.findIndex((row) => row.id === itemId);
      const beside = live[at + (direction === 'up' ? -1 : 1) * (passing?.length ?? 1)];
      if (!tableDraft || at < 0 || !beside) return false;
      const besideAt = all.findIndex((row) => row.id === beside.id);
      tableDraft.move(itemId, direction === 'up' ? (all[besideAt - 1]?.id ?? null) : beside.id);
      return true;
    },
    deleteRow: async ({ itemId }) => {
      const all = draft.tableRowsNow();
      const position = all.findIndex((row) => row.id === itemId);
      const row = rowNow(itemId);
      if (!tableDraft || !row) return null;
      const snapshot: ActivitySnapshot = {
        title: row.titleText,
        durationMinutes: row.durationMinutes,
        songItemId: row.unpickedMusic ? 0 : row.songItemId,
        attributeValues: valuesOf(row, NO_EDITS),
        afterItemId: all[position - 1]?.id ?? null,
        position,
      };
      keepRemoved(snapshot, row);
      tableDraft.remove(itemId);
      return snapshot;
    },
    restoreRow: async ({ snapshot }) => {
      const removed = visit.removed.get(snapshot);
      if (!removed) return null;
      const { id } = removed.activity;
      if (draft.deleted(id)) {
        draft.restore(id);
        return id;
      }
      // Gone from Rock (deleted in Cards): it comes back as a new row of the draft.
      const all = draft.tableRowsNow();
      const after = snapshot.afterItemId;
      const anchor = after === null || all.some((row) => row.id === after) ? after : (all[Math.min(snapshot.position, all.length) - 1]?.id ?? null);
      const values: Record<string, string> = {
        ...valuesOf(removed.activity, NO_EDITS),
        // Music with no song picked reads as no song: the snapshot says it.
        ...(snapshot.songItemId === 0 ? { [SONG_FIELD_KEY]: UNPICKED_SONG } : {}),
        ...Object.fromEntries(removed.unsaved.map((entry) => [entry.field, entry.value])),
      };
      // It stays the same row of the day's other services.
      const siblingKey = snapshot.attributeValues[SIBLINGKEY_ATTRIBUTE_KEY] ?? removed.activity.siblingKey;
      if (siblingKey) values[SIBLINGKEY_ATTRIBUTE_KEY] = siblingKey;
      const made = draft.addRow(anchor === null ? [] : [anchor], values);
      if (made !== null) draft.broughtBack(made, snapshot);
      return made;
    },
    hasRow: (itemId) => rowNow(itemId) !== undefined,
    neighbour: (itemId, direction) => neighbourId(liveNow(), itemId, direction),
    untouched: (itemId) => {
      const made = visit.added.get(itemId);
      const row = rowNow(itemId);
      if (!made || !row) return true;
      return sameSection(row, made.versions) && readsAsOneOf(row, made.versions, { snapshot: NO_EDITS, columns: plan.columns, songs: cells.current.songs });
    },
  };
  const draftRowOps = useRef(draftOps);
  draftRowOps.current = draftOps;

  // Row changes are applied long after the render that asked for them (a step of Undo): they use the latest render's functions.
  const rowWork = useRef({ moveRow, dropRow, bringBack, untouched });
  rowWork.current = { moveRow, dropRow, bringBack, untouched };
  /** The typed row operations (issue 351): each wraps one structural action, on this visit's service only. */
  const bulkRows = useMemo<BulkRowOperations | undefined>(() => {
    if (!actions) return undefined;
    const here = () => channelRef.current === visit.channelId;
    /** The Table's draft, when it is what is on screen. */
    const drafted = () => (inTableDraft.current ? draftRowOps.current : null);
    return {
      // A new activity is only ever a row of a draft.
      insertRow: async (input) => (here() ? (drafted()?.insertRow(input) ?? null) : null),
      moveRow: async (input) => (here() ? (drafted()?.moveRow(input) ?? rowWork.current.moveRow(input)) : false),
      deleteRow: async (input) => (here() ? (drafted()?.deleteRow(input) ?? rowWork.current.dropRow(input.itemId)) : null),
      restoreRow: async (input) => (here() ? (drafted()?.restoreRow(input) ?? rowWork.current.bringBack(input.snapshot)) : null),
      refresh: () => actions.refresh?.(),
      hasRow: (itemId) => drafted()?.hasRow(itemId) ?? rowsRef.current.some((row) => row.id === itemId),
      neighbour: (itemId, direction) => {
        const table = drafted();
        return table ? table.neighbour(itemId, direction) : neighbourId(rowsRef.current, itemId, direction);
      },
      untouched: (itemId) => drafted()?.untouched?.(itemId) ?? rowWork.current.untouched(itemId),
      outdated: () => !inTableDraft.current && outdatedRows.current,
    };
  }, [actions, visit]);
  const commands = useMemo(() => (bulkRows ? createRowCommands(bulkRows, history) : null), [bulkRows, history]);
  movedRef.current = (moves) => {
    for (const move of moves) commands?.moved(move.id, move.direction, move.passed);
  };

  /** Every "Add activity" entry point (empty runsheet, end of the timeline) adds at the end. */
  const addAtEnd = () => addAfter(lastActivityId(draftRows));

  /** A move from a row's menu is one of the reordering state's, stored at its Save. */
  const move = (activity: PlanActivity, direction: 'up' | 'down') =>
    draft.ask(() => {
      const state = reorderHandle.current;
      state?.start(draft.resolve(activity.id));
      state?.moveBy(draft.resolve(activity.id), direction === 'up' ? -1 : 1);
    });

  const duplicate = (activity: PlanActivity) => addDraft(activity.id, () => copyValues(activity.id), activity.id);

  const remove = async (activity: PlanActivity) => {
    setConfirmDelete(null);
    const index = rows.findIndex((row) => row.id === activity.id);
    const result = await write(
      () => actions!.deleteActivity({ itemId: activity.id, baseFields: asKnown(activity) }),
      `Could not delete "${label(activity)}".`,
      { change: `delete ${activity.id}` },
    );
    if (!result || !('restore' in result)) return;
    draft.dropRow(activity.id);
    const neighbour = index < 0 ? undefined : (rows[index + 1] ?? rows[index - 1]);
    const snapshot = result.restore as ActivitySnapshot;
    keepRemoved(snapshot, rowsRef.current.find((row) => row.id === activity.id) ?? activity);
    apply((prev) => prev.filter((row) => row.id !== activity.id));
    if (editingId === activity.id) setEditingId(null);
    pendingFocus.current = neighbour ? neighbour.id : null;
    focusEmpty.current = !neighbour;
    setToast({ message: `"${label(activity)}" deleted.`, undo: commands?.removed(activity.id, snapshot) });
    actions?.refresh?.();
  };

  /** Set while the delete toast's own Undo runs: its button goes, so focus lands on the activity it brings back. */
  const focusRestored = useRef(false);
  /** The delete toast's Undo runs that delete's own step of the history. */
  const undo = async (step: HistoryStep) => {
    if (busyRef.current) return;
    focusRestored.current = true;
    copy.pressed(step);
    const walk = await history.undoStep(step);
    focusRestored.current = false;
    if (!walk || channelRef.current !== visit.channelId) return;
    report(walk, 'undo');
    if (walk.outcome === 'done') setToast((current) => (current?.undo === step ? null : current));
  };

  const editingShown = editorAllowed && editingId !== null && renderEditor ? shownRows.find((row) => row.id === editingId) : undefined;
  // The editor reads the row with the draft's changes; the list behind keeps what is stored.
  const draftEditor = editingShown ? draft.editor(editingShown.id, shownRows) : undefined;
  const editing = draftEditor?.activity;
  /** Section headings are offered only where the runsheet can hold them, to someone who may edit now. */
  const sectionsOn = canEdit && Boolean(plan.sectionsEnabled);
  const sectionSheet = sectionsOn ? sections.sheet(draftEditor && { rows: draftEditor.draft.rows, set: draft.set }) : null;
  /** The open editor, over the draft. */
  const editorNode = (activity: PlanActivity, close: () => void): ReactNode => (
    <HistoryContext.Provider key={editorRound} value={history}>
      <EditorDraftContext.Provider value={draftEditor?.draft ?? null}>
        <SectionEditorContext.Provider value={{ clockShift: shift, openTiming: sectionsOn ? () => openSheet(draft.resolve(activity.id), 'timing') : undefined }}>
          {renderEditor?.(activity, close)}
        </SectionEditorContext.Provider>
      </EditorDraftContext.Provider>
    </HistoryContext.Provider>
  );
  // Issue 342 F3: the open editor is one history entry, so the phone's Back closes it over the view
  // that opened it instead of leaving the page.
  const editingRowId = editing?.id;
  const closeOnBack = () => {
    setEditingId(null);
    const opener = editorOpener.current;
    editorOpener.current = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else if (editingRowId !== undefined) rowRefs.current.get(editingRowId)?.focus({ preventScroll: true });
  };
  // With unsaved changes Back asks first, and the editor keeps its history entry meanwhile.
  useOverlayHistory(editing !== undefined, closeOnBack, { canClose: () => draft.canClose(closeOnBack) });
  const openEditor = (id: number) => draft.openEditor(id);
  // Drops the tap on a compared service that still waits for a closed editor's step back.
  const dropWaitingOpen = useRef<(() => void) | null>(null);
  useEffect(() => () => dropWaitingOpen.current?.(), []);
  // From the walk, not the last row: the last section's set end is the runsheet's end (#255).
  const plannedEnd = walkRows(shownRows, plan.serviceStartMinutes).plannedEndMinutes;
  const entitledNotes = notes;
  const noteProps = { channelId: plan.channelId, canEdit, offline, onNotesChange: setNotes };
  const rosterMark = useRosterMark();
  const roleProps = {
    roles: plan.keyRoles,
    // T21: key roles are plain text while reading a running service.
    canEdit: plan.canEdit && !readFirst,
    offline,
    // A Global runsheet serves every campus, so its notes name none. Its clock is the viewer's.
    campus: globalTime ? undefined : campusName,
    rosterUrl: plan.rosterUrl,
    onChangeRole: props.onChangeRole,
    roleOptions: props.roleOptions,
  };

  // Issue 543 C: the header of a Global runsheet carries the mark and, on a phone, gives it and the whole title
  // their room (S5). A link to one carries the viewer's time; the Runsheet tab only the schedule.
  const isGlobal = Boolean(globalTime || live?.schedule.global || props.saved?.global);

  const syncChip = props.saved ? (
    props.saved.chip
  ) : offline ? (
    <span className="v3-sync v3-ws-sync-warn" role="status">
      <SignalSlashIcon aria-hidden="true" className="v3-ic-s" />
      Offline
    </span>
  ) : plan.canEdit ? (
    <span className="v3-sync" role="status">
      <CheckIcon aria-hidden="true" className="v3-ic-s" />
      Saved
      {props.savedAt ? <span className="v3-ws-desk"> · {props.savedAt}</span> : null}
    </span>
  ) : (
    <span className="v3-sync" role="status">
      <CheckIcon aria-hidden="true" className="v3-ic-s" />
      {isGlobal && props.savedAt ? (
        // Under 600 the tick and the time are enough; a screen reader still hears the word.
        <span>
          <span className="v3-ws-upd-word">Updated </span>
          {props.savedAt}
        </span>
      ) : (
        <>Updated{props.savedAt ? ` ${props.savedAt}` : ''}</>
      )}
    </span>
  );

  const toastEl = toast ? (
    <Toast
      action={
        toast.undo && history.holds(toast.undo) ? (
          <button
            type="button"
            className="v3-ws-toast-act"
            disabled={busy}
            onClick={() => toast.undo && void undo(toast.undo)}
          >
            Undo
          </button>
        ) : undefined
      }
    >
      {toast.message}
    </Toast>
  ) : null;

  // T21: the sub line leads with Live or Ended (a word, never colour alone). While running the
  // date steps aside under 600 and from 900 to 1179 so campus and venue stay visible (13.2).
  const word = phaseWord(phase);
  const template = phase === 'template' && Boolean(live?.schedule.template);
  const trail = (more: boolean) => (more ? ' · ' : '');
  // A Global heading's "Global" (heading.ts) is said by the mark, so the line does not write it twice. A Global
  // runsheet keeps its date while it runs: its line may wrap, so nothing has to step aside.
  const place = isGlobal ? props.sub.replace(/^Global(?: · )?/, '') : props.sub;
  const line = (
    <>
      {word === 'Live' ? (
        <span className="v3-ws-live">
          <SignalIcon aria-hidden="true" className="v3-ic-s" />
          Live
        </span>
      ) : word === 'Ended' ? (
        <span className="v3-ws-ended">Ended</span>
      ) : null}
      {word ? trail(Boolean(props.time || props.date || place)) : null}
      {props.time ? <span className="v3-ws-narrow">{props.time}{trail(Boolean(props.date || place))}</span> : null}
      {props.date ? <span className={running && !isGlobal ? 'v3-ws-date-live' : undefined}>{props.date}{trail(Boolean(place))}</span> : null}
      {place}
    </>
  );
  const sub = template ? (
    // Not whether it is the default: that depends on the other templates, and the Templates list says it.
    <>Template · {campusName}</>
  ) : isGlobal ? (
    // The mark is read last and drawn first (workspace.css), so it is whole however long the line is.
    <>
      <span>
        {line}
        {word || props.date || place ? <VisuallyHidden> · </VisuallyHidden> : null}
      </span>
      <GlobalMark />
    </>
  ) : (
    line
  );

  const titleText = (
    <>
      <span>{props.title}</span>
      {props.time ? <span className="v3-ws-wide"> · {props.time}</span> : null}
    </>
  );
  const tab = props.entry === 'tab';
  const choices =
    tab && props.services && props.onPickService
      ? props.services.map((service) => ({
          id: service.id,
          title: service.title,
          time: service.time,
          phase: service.id === plan.channelId ? phase : servicePhase(live?.schedule.dateKey ?? null, service.window, clock),
        }))
      : null;

  // T21: the workspace bar (13.3). Planners get the full bar; view-only people only the Timeline / Table switch (#305).
  const viewerSwitch = viewer && props.renderBulk !== undefined && props.onLayoutChange !== undefined;
  // Issue 670: the services of this day at this venue. The list is read once the page is idle; after a switch the
  // day is known already.
  const listed = useMemo(
    () => (compare?.listing === 'ready' ? servicesOfDay({ channelId, name: plan.name }, compare.services) : null),
    [compare?.listing, compare?.services, channelId, plan.name],
  );
  useEffect(() => {
    if (listed) rememberDay(channelId, listed);
  }, [listed, channelId]);
  const day = props.saved ? [] : (listed ?? dayOf(channelId));
  const keptMarks = useKeptMarks();
  const unsavedServices = draft.count > 0 && draft.dirty ? new Set([...keptMarks, channelId]) : keptMarks;
  // In the Table alone (Rico, 31 Dec): Cards has the compare toggles in that place.
  const tabs =
    bulk && day.length > 1 ? (
      <ServiceTabs
        services={day}
        openId={channelId}
        unsaved={unsavedServices}
        hrefOf={(id) => withViewOf(serviceAddress(id), true)}
        onOpenPressed={() => comparing && changeLayout('bulk')}
        onSwitch={props.flushSaves}
        preload={props.preload}
        readAt={plan.loadedAt}
        offline={offline}
      />
    ) : undefined;
  const compareToggles = !bulk && Boolean(compare && compare.toggles.length > 0);
  /** In the Table Compare is in the More menu. */
  const menuCompare = bulk && Boolean(compare && compare.toggles.length > 0);
  // Issue 330: the right column's details toggle ends the second bar from 1180, while the column is there to
  // hide: not in compare, Bulk edit or while the activity editor holds that column (an empty runsheet keeps it).
  const filledRoles = plan.keyRoles.filter(isRoleFilled).length;
  const details =
    !comparing && !bulk && !editing ? (
      <DetailsToggle collapsed={sideCollapsed} filled={filledRoles} total={rosterMark ? 0 : plan.keyRoles.length} onToggle={() => setSideCollapsed(!sideCollapsed)} />
    ) : undefined;
  const barState: WorkspaceBarState | null = !planner ? (viewerSwitch || compareToggles || tabs || details ? 'view' : null) : readFirst ? 'read' : reorder.active ? 'reorder' : 'edit';
  const reorderBar: ReorderBarProps | undefined = reorder.active
    ? {
        moved: draft.movedCount,
        canMoveUp: reorder.canMoveUp && !draft.saving,
        canMoveDown: reorder.canMoveDown && !draft.saving,
        canUndo: reorder.canUndo && !draft.saving,
        onMoveUp: () => reorder.moveSelected('up'),
        onMoveDown: () => reorder.moveSelected('down'),
        onUndo: reorder.undo,
        draft: {
          onCancel: draft.cancelReorder,
          onSave: () => void draft.save(),
          saving: draft.saving,
          canSave: !offline && draft.dirty && !draft.saving,
          failed: draft.failed,
        },
      }
    : undefined;
  // 14.21 T4: under 900 reading a running service puts Edit under the header, not in it. Until the
  // browser has said how wide it is, both are rendered and the stylesheet shows one; after that only
  // the one that is shown (phone landscape keeps Edit in the header row, as at 900).
  const readingBelow = viewport.narrow !== false && !viewport.landscape;
  const readingInHeader = viewport.narrow !== true || viewport.landscape;
  const readingRow =
    barState === 'read' && readingBelow ? <ReadingRow presence={props.presence} onEdit={startEditing} toggleRef={readingToggleRef} /> : null;
  const layoutSwitch = props.renderBulk && props.onLayoutChange ? changeLayout : undefined;
  const bar = props.saved ? (
    // Issue 624: the saved copy's second bar holds the line on what is being done, and the details toggle
    // where the fresh bar has it. It is as tall as the fresh bar, so the rows below do not move.
    <div className="v3-wsbar" data-state="view" data-saved="">
      {props.saved.note('bar')}
      <span className="v3-wsbar-gap" />
      {details ? (
        <>
          <span className="v3-wsbar-div" aria-hidden="true" />
          {details}
        </>
      ) : null}
    </div>
  ) : barState && (barState !== 'edit' || layoutSwitch || props.presence || compareToggles || tabs || details || historyShown) && (barState !== 'read' || readingInHeader) ? (
    <WorkspaceBar
      state={barState}
      reorder={reorderBar}
      presence={props.presence}
      layout={bulk ? 'bulk' : 'timeline'}
      tools={
        historyShown ? (
          <BulkBarTools
            undo={tableUndo}
            tools={bulk ? tools : null}
            label={bulk ? 'Table tools' : 'Undo and redo'}
            part={tabs ? 'undo' : undefined}
            keepRoom={Boolean(tabs) && !phoneBar}
          />
        ) : undefined
      }
      formatTools={historyShown && tabs ? <BulkBarTools undo={tableUndo} tools={tools} part="format" /> : undefined}
      tabsFirst={phoneBar}
      formatting={bulk && historyShown && tools?.formatting === true}
      zoom={bulk && !comparing ? <ZoomPills store={zoom} /> : undefined}
      onLayoutChange={layoutSwitch}
      tabs={tabs}
      compare={barCompare}
      onEdit={startEditing}
      onFinish={finishEditing}
      toggleRef={toggleRef}
      details={details}
    />
  ) : null;

  // 14.21 T5: a planner reading a running service also finds Edit first in the More menu, at every width.
  // 14.5: Reorder activities, after Export PDF. Planners with editing on, when there is something to reorder.
  const reorderItem: MenuItem | null =
    canEdit && !bulk && !comparing && !reorder.active && draftRows.length > 1
      ? { id: 'reorder', label: 'Reorder activities', icon: <ArrowsUpDownIcon aria-hidden="true" className="v3-ic" />, onSelect: () => draft.ask(() => reorderHandle.current?.start()) }
      : null;
  // Issue 309: the prep sheet from the menu too, after Duplicate, for whoever could press its pencil. Where the
  // pencil hides for a reason that passes, the line stays and says the reason. Not on a template, and not in
  // compare, which has no prep sheet.
  const startBlocked = offline ? 'Needs a connection' : bulk && draft.dirty ? 'Save first' : null;
  const startItem: MenuItem | null =
    canEdit && props.prep?.client && !reorder.active && !comparing && !live?.schedule.template
      ? {
          id: 'start-time',
          label: startBlocked ? (
            <>
              Change start time <span className="v3-act-small v3-muted">{startBlocked}</span>
            </>
          ) : (
            'Change start time'
          ),
          icon: <PencilSquareIcon aria-hidden="true" className="v3-ic" />,
          disabled: startBlocked !== null,
          onSelect: prep.press,
        }
      : null;
  const withStartTime = (props.moreItems ?? []).flatMap((item) => (item.id === 'duplicate' && startItem ? [item, startItem] : [item]));
  // Offline it is not known whether there is a template to go back to: the line says why it waits.
  const resettable = canEdit && resetPage.reset && !reorder.active && !comparing && !live?.schedule.template && (resetPage.offered ?? offline);
  const menuBase = resettable
    ? withReset(withStartTime, startBlocked, () => {
        if (!draft.elsewhere()) draft.ask(() => void resetPage.reset?.ask());
      })
    : withStartTime;
  const pdfAt = menuBase.findIndex((item) => item.id === 'pdf');
  // Issue 670: in the Table Compare is here, with the day's other services to choose from.
  const compareItem: MenuItem | null = menuCompare
    ? { id: 'compare', label: 'Compare', icon: <ViewColumnsIcon aria-hidden="true" className="v3-ic" />, onSelect: () => draft.ask(() => setCompareOpen(true)) }
    : null;
  const added = [compareItem, reorderItem].filter((item): item is MenuItem => item !== null);
  const withReorder: MenuItem[] | undefined =
    added.length > 0 ? [...menuBase.slice(0, pdfAt + 1), ...added, ...menuBase.slice(pdfAt + 1)] : props.moreItems && menuBase;
  const moreItems: MenuItem[] | undefined =
    readFirst && withReorder && withReorder.length > 0
      ? [{ id: 'edit', label: 'Edit', icon: <PencilSquareIcon aria-hidden="true" className="v3-ic" />, onSelect: startEditing }, ...withReorder]
      : withReorder;

  const header = (
    <header
      className="v3-svc-top v3-ws-top"
      ref={headerRef}
      data-tiny={viewport.tiny || undefined}
      data-landscape={viewport.landscape || undefined}
      data-global={isGlobal || undefined}
    >
      <div className={tab ? 'v3-svc-bar v3-ws-tab' : 'v3-svc-bar'}>
        {tab ? null : <BackLink href={props.backHref} channelId={plan.channelId} />}
        <div className="v3-svc-ttl">
          <h1>
            {choices && campusName ? (
              <ServicePicker services={choices} selectedId={plan.channelId} campusName={campusName} onPick={pickService}>
                {titleText}
              </ServicePicker>
            ) : (
              titleText
            )}
          </h1>
          <p className={isGlobal ? 'v3-svc-sub v3-ws-sub v3-ws-sub-global' : 'v3-svc-sub v3-ws-sub'}>{sub}</p>
        </div>
        <div className="v3-svc-tools">
          {draft.chip ?? (plan.canEdit && props.sync !== undefined ? props.sync : syncChip) /* T11: sync, 542: the draft's */}
          {bar}
          {rsvpHref ? <RsvpCheckInLink href={rsvpHref} className="v3-door-head" /> : null}
          {props.headerTools}
          {moreItems && moreItems.length > 0 ? (
            <Menu
              label="More actions"
              trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />}
              items={moreItems ?? []}
            />
          ) : null}
        </div>
      </div>
      {applyDay && canEdit && !offline && !reorder.active && phase !== 'template' ? (
        <ApplyLine apply={applyDay} day={dayWords(live?.schedule.dateKey, props.today ?? live?.clock?.dateKey)} />
      ) : null}
      {reorder.dragging ? (
        <div className="v3-ws-cancel" data-over={reorder.overCancel || undefined} aria-hidden="true">
          {reorder.overCancel ? RELEASE_TO_CANCEL : DROP_TO_CANCEL}
        </div>
      ) : null}
      {planner || historyShown ? <LiveRegion>{announcement}</LiveRegion> : null}
      {compareOpen && compare && menuCompare
        ? createPortal(
            <CompareSheet
              set={compare}
              onClose={() => setCompareOpen(false)}
              onCompare={(ids) => {
                // Compare is a step of its own: the sheet's close must not step back over it.
                leavingWithOverlay();
                setCompareOpen(false);
                compare.apply(ids);
              }}
            />,
            document.querySelector('.v3') ?? document.body,
          )
        : null}
    </header>
  );

  // Issue 303 (Rico's compare R4): compare under the same header and bar, the whole run of each
  // service toggled on, in place of the timeline or the grid. Only the header stays fixed.
  if (comparing && compare) {
    // Rico (compare R5): a compared service opens in the app, at the activity whose time was tapped,
    // after unsaved changes are asked about. Issue 342: a time in this service's own column
    // opens that activity's editor over compare where editing is on, so Close and Done come back to the
    // same table at the same scroll. Otherwise leaving compare is a history step (issue 330) that
    // remembers this compare, so Back (the arrow or the browser's) returns to it.
    const openService: OpenService = (id, activityId, from) => {
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // The activity already in the editor is not left.
      if (id === plan.channelId && activityId !== undefined && activityId === editingId && !editorLeaving()) return;
      const go = () => draft.ask(() => goToService(id, activityId, from, opener));
      // Runsheet 542: told of every tap, so that the latest one wins over an editor still being opened. Another
      // service's activity is edited here: this service is not left, so only its open editor is asked about.
      const edit = props.editOther?.(compare, id, activityId, from?.control);
      if (!edit) return go();
      // The latest tap wins over one still waiting.
      dropWaitingOpen.current?.();
      const open = () => {
        setEditingId(null);
        edit(go);
      };
      if (editingId === null) open();
      else draft.ask(open);
    };
    const goToService = (id: number, activityId: number | undefined, from: Parameters<OpenService>[2], opener: HTMLElement | null) => {
      // The latest tap wins over one still waiting.
      dropWaitingOpen.current?.();
      if (id === plan.channelId && activityId !== undefined && editorAllowed && renderEditor) {
        editorOpener.current = opener;
        setEditingId(activityId);
        return;
      }
      // Leaving compare writes history, so it waits for a closed editor's own step back (issue 759).
      dropWaitingOpen.current = afterOverlayStep(() => {
        const others = compare.slots.filter((slot) => slot.service.channelId !== plan.channelId).map((slot) => slot.service);
        const key = rememberCompare({
          from: plan.channelId,
          to: id,
          with: others,
          scrollY: window.scrollY,
          at: activityId !== undefined ? { channelId: id, activityId, title: from?.title ?? '' } : undefined,
          control: from?.control,
          selfName: compactTime(compare.self.time) || compare.self.title,
          otherNames: others.map((service) => compactName(service, compare.self)),
        });
        if (id === plan.channelId) {
          if (key) stepToOwnTimeline(key);
          if (activityId !== undefined && !bulk) revealId.current = activityId;
          compare.clear();
          return;
        }
        props.flushSaves?.();
        const href = key ? withParam(serviceHref(id, activityId), BACK_PARAM, key) : serviceHref(id, activityId);
        if (props.navigate) props.navigate(href);
        else window.location.assign(href);
      });
    };
    return (
      <div className="v3-ws v3-ws-cmp" data-phase={phase} data-tiny={viewport.tiny || undefined} data-landscape={viewport.landscape || undefined}>
        {header}
        <section className="v3-ws-cmp-body" aria-label="Compare" tabIndex={-1}>
          <CompareTable
            slots={compare.slots}
            self={compare.self}
            viewId={viewId}
            songTitle={compare.songTitle}
            onOpen={openService}
            onRetry={compare.retry}
            editable={plan.canEdit}
            here={here}
          />
        </section>
        <LiveRegion>{returnSay}</LiveRegion>
        <ViewSelector value={viewId} onChange={changeView} />
        <TypeControls surface="grid" />
        {toastEl}
        {editing && renderEditor ? (
          <aside className="v3-svc-side v3-ws-editor v3-ws-cmp-ed" aria-label="Edit activity">
            <EditorServiceContext.Provider value={columnName(compare.slots[0], compare.slots[0].service)}>
              {editorNode(editing, () => {
                setEditingId(null);
                const opener = editorOpener.current;
                editorOpener.current = null;
                if (opener?.isConnected) opener.focus({ preventScroll: true });
              })}
            </EditorServiceContext.Provider>
          </aside>
        ) : null}
        {sectionSheet}
      {draft.elements}
      </div>
    );
  }

  // T11: bulk edit under the same header. T22: on every width, with the same View button and team
  // selection as the timeline (13.6) and the campus time row of a running service (13.5).
  // It comes before the empty state so a planner in bulk edit stays there and adds the first row from the grid.
  // #305: a viewer on an empty runsheet gets the empty state below, not an empty table.
  if (bulk && props.renderBulk && !(viewer && rows.length === 0)) {
    const lead = {
      header,
      below: (
        <>
          {props.notice}
          <KeyRolesStrip
            {...roleProps}
            service={plan.name}
            activities={tableLive ?? shownRows}
            initialOpen={initial?.disclosures?.includes('roles')}
            aside={rsvpRow}
            draftOpen={tableDraft !== undefined && draft.count > 0}
          />
        </>
      ),
    };
    return (
      <div className="v3-ws v3-ws-bulk" data-phase={phase} data-tiny={viewport.tiny || undefined} data-landscape={viewport.landscape || undefined}>
        {/* Issue 520: the grid draws the header and Key roles inside its own scroller, above the table, so they scroll
            away with it. */}
        <BulkGridContext.Provider
          value={{
            ...gridContext,
            lead,
            prepDay: prep.day,
            prepEdit: prep.canChange ? { label: prep.label, onPress: prep.press } : undefined,
            draft: tableDraft,
          }}
        >
          {props.renderBulk(shownRows, { addActivity: addAtEnd, busy, readOnly: viewer, rows: viewer ? undefined : bulkRows })}
        </BulkGridContext.Provider>
        <ViewSelector value={viewId} onChange={changeView} />
        <TypeControls surface="grid" />
        {toastEl}
        {prep.elements}
      {draft.elements}
      </div>
    );
  }

  /** "Add row" with its two kinds where sections are on; else "Add activity" alone. */
  const addControl = (empty: boolean) =>
    sectionsOn ? (
      <div
        ref={(el) => {
          if (empty) emptyAddRef.current = el?.querySelector('button') ?? null;
        }}
      >
        <Menu
          label="Add row"
          triggerClassName={empty ? 'v3-btn v3-btn-primary' : 'v3-btn'}
          trigger={
            <>
              <PlusIcon aria-hidden="true" className="v3-ic" />
              Add row
            </>
          }
          placement="start"
          viewportAnchored
          items={[
            { id: 'activity', label: 'Activity', disabled: busy, onSelect: addAtEnd },
            { id: 'section', label: 'Section', disabled: busy, onSelect: () => addSection(null) },
          ]}
        />
      </div>
    ) : (
      <Button
        ref={empty ? emptyAddRef : undefined}
        variant={empty ? 'primary' : undefined}
        icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
        busy={empty ? busy : undefined}
        busyLabel={empty ? 'Adding' : undefined}
        disabled={empty ? undefined : busy}
        onClick={addAtEnd}
      >
        Add activity
      </Button>
    );

  if (draftRows.length === 0) {
    return (
      <div className="v3-ws">
        {header}
        {props.notice}
        {readingRow}
        {/* Issue 330: an empty runsheet keeps the right column (and the disclosures under 1180). */}
        <div className="v3-svc-body v3-ws-body">
          <section className="v3-tl v3-ws-tl" aria-label="Cards">
          <div className="v3-ws-inline">
            <KeyRolesDisclosure {...roleProps} aside={rsvpRow} open={disclosures.has('roles')} onToggle={() => toggleDisclosure('roles')} />
            {entitledNotes ? (
              <PreacherNotesDisclosure {...noteProps} notes={entitledNotes} open={disclosures.has('notes')} onToggle={() => toggleDisclosure('notes')} />
            ) : null}
            {props.saved?.notesSectionShown ? <PreacherNotesLoading failed={props.saved.notesFailed} open={disclosures.has('notes')} onToggle={() => toggleDisclosure('notes')} /> : null}
          </div>
          <div className="v3-ws-empty">
            <p className="v3-ws-empty-t">No activities yet</p>
            <p>
              {canEdit
                ? 'Add the first activity, or start again from a template.'
                : readFirst
                  ? 'Turn on Edit to add the first activity.'
                  : 'Nothing has been added to this runsheet yet.'}
            </p>
            {prep.emptyLine()}
            {canEdit ? addControl(true) : null}
          </div>
          </section>
          <aside className="v3-svc-side v3-ws-side" aria-label="Service context">
            <KeyRolesSection {...roleProps} />
            {entitledNotes ? <PreacherNotesSection {...noteProps} notes={entitledNotes} /> : null}
            {props.saved?.notesSectionShown ? <PreacherNotesLoading failed={props.saved.notesFailed} /> : null}
          </aside>
        </div>
        {props.saved?.note('float')}
        {toastEl}
        {prep.elements}
      {draft.elements}
      </div>
    );
  }

  const firstTimedId = shownRows.find((row) => !row.section)?.id;
  const renderRow = (activity: PlanActivity, index: number, past: boolean) => {
    // A new activity of the draft: its row opens the editor, and has nothing else to offer until it is saved.
    const isDraft = activity.id < 0;
    const activitySongs = draft.songsFor(activity);
    // Editors see how far a section's rows are off its set time; viewers see the set time alone.
    const times = activity.section ? headingTimes(shownRows, index, plan.serviceStartMinutes + shift) : null;
    const heading = times
      ? {
          setTime: times.setTime,
          off: plan.canEdit ? times.off : '',
          plain: !plan.canEdit && hasNothingToOpen(activity, activitySongs.length),
        }
      : undefined;
    const open = expanded.has(activity.id) && !heading?.plain;
    // The pinned heading's neighbours are folded away: anything that could move or add rows from it shows
    // them first, so its effect is on screen.
    const held = !past && index === pinned;
    const unfold = () => {
      if (!held) return;
      setHideEarlier(false);
      setReveal({ id: activity.id });
    };
    const reordering = reorder.rowReorder(activity);
    // An open activity shows its detail, songs and team notes in full below, so the preview lines go.
    // The wide row's notes cell stays, empty: it keeps the columns in place.
    let line = open ? null : collapsedLine(activity, view, activitySongs.map((song) => song.title));
    // Elapsed activities go quiet but keep the team's note and the songs: only the detail preview is dropped.
    if (past && line?.kind === 'detail') line = null;
    const change = changeByItem.get(activity.id);
    const names = peopleNames(activity);
    const plainTitle = activity.titleText ? <TitleWithKey activity={activity} /> : <span className="v3-muted">Untitled activity</span>;
    // T12: "<name> is editing" beside the title of an activity someone else has open.
    const editor = editingBy?.[activity.id];
    const title = isDraft ? (
      <>
        {plainTitle}
        <RowTag kind="draft" />
      </>
    ) : editor ? (
      <>
        {plainTitle}{' '}
        <Tag tone="quiet" icon={<PencilIcon aria-hidden="true" className="v3-ic-s" />}>
          {editor} is editing
        </Tag>
      </>
    ) : (
      plainTitle
    );
    const sub =
      line?.kind === 'team' ? (
        <span className="v3-ws-lens">
          <b>{line.label}:</b> {line.text}
        </span>
      ) : (
        line?.text
      );
    let wideSub: ReactNode = activitySongs.map((song) => song.title).join(' · ');
    // A heading has no notes column: its wide row names the teams with a note in All, and reads the line
    // under it in a team's view.
    if (heading) {
      const teams = view.id === 'all' ? teamsWithNotes(activity) : [];
      wideSub = view.id !== 'all' ? sub : teams.length > 0 ? `Notes for ${teams.join(', ')}` : null;
    }
    const swipeable: ItemSwipe | undefined = canEdit && !isDraft
      ? {
          onEdit: renderEditor ? () => openEditor(activity.id) : undefined,
          onDuplicate: () => {
            unfold();
            void duplicate(activity);
          },
          onDelete: () => setConfirmDelete(activity),
          busy,
        }
      : undefined;
    return (
      <ActivityItem
        key={activity.id}
        flipKey={rowFlipKey(activity.id)}
        label={label(activity)}
        headerRef={(el) => {
          if (el) rowRefs.current.set(activity.id, el);
          else rowRefs.current.delete(activity.id);
        }}
        start={formatClock((reorder.previewStart(activity.id) ?? activity.plannedStartMinutes) + shift)}
        duration={formatDuration(activity.durationMinutes)}
        title={
          open && change ? (
            <span className="v3-ws-ttl">
              <Dot />
              {title}
            </span>
          ) : (
            title
          )
        }
        people={names.length > 0 ? names.join(', ') : undefined}
        heading={heading}
        wideSub={open ? undefined : wideSub}
        notes={heading || open ? null : <NotesCell activity={activity} view={view} />}
        sub={sub}
        change={!open && change ? changeLine(change) : undefined}
        expanded={open}
        onToggle={() => (isDraft ? openEditor(activity.id) : toggle(activity.id))}
        markClass={isDraft ? ROW_MARK_CLASS.draft : undefined}
        past={past}
        quiet={past || (!heading && !isRelevant(activity, view))}
        prepDay={activity.id === firstTimedId ? prep.day : null}
        prepEdit={activity.id === firstTimedId && prep.canChange ? { label: prep.label, onPress: prep.press } : undefined}
        sync={props.rowSync?.[activity.id]}
        swipe={reorder.active ? undefined : swipeable}
        // A drag cannot start while rows are about to appear above the finger: from the pinned heading the first
        // touch only shows them.
        reorder={
          held && reordering
            ? {
                ...reordering,
                onSelect: () => {
                  unfold();
                  reordering.onSelect();
                },
                onGripDown: unfold,
              }
            : reordering
        }
        onLongPress={
          // While the editor holds unsaved changes a hold does not start reordering: Reorder asks first.
          canEdit && !bulk && draftRows.length > 1 && !isDraft && !(draft.dirty && !reorder.active)
            ? held
              ? () => {
                  unfold();
                  reorder.start(activity.id);
                }
              : reorder.onLongPress
            : undefined
        }
        open={swipe.open?.id === activity.id ? swipe.open.side : null}
        onOpenChange={(side) => swipe.set(activity.id, side)}
        onSwipeStart={() => swipe.start(activity.id)}
        onHold={swipe.touch}
      >
        <ActivityBody
          activity={activity}
          view={view}
          songs={activitySongs}
          change={change}
          keyControl={
            canEdit && plan.songKeysEnabled && activity.songItemId !== null
              ? {
                  songKeysEnabled: true,
                  offline,
                  onKeyChange: (nextKeys) => {
                    const writes = keyEditWrites(activity, nextKeys);
                    draft.onKeySet(activity.id, activity.songItemId, nextKeys);
                    draft.setMany(activity.id, writes);
                  },
                  otherServiceOffer:
                    activity.songKeys && draft.applyKeyToOtherService ? (
                      <OtherServiceKeyOffer
                        targets={draft.otherServiceKeyTargets(activity.songItemId, activity.id, activity.songKeys)}
                        keys={activity.songKeys}
                        disabled={offline}
                        onApply={draft.applyKeyToOtherService}
                      />
                    ) : undefined,
                }
              : undefined
          }
          edit={
            canEdit
              ? {
                  onEdit: renderEditor ? () => openEditor(activity.id) : undefined,
                  onAddBelow: () => {
                    unfold();
                    void addAfter(activity.id);
                  },
                  onAddAbove: () => {
                    unfold();
                    void addAfter(previousActivityId(draftRows, activity.id));
                  },
                  onMove: (direction) => {
                    unfold();
                    void move(activity, direction);
                  },
                  onReorder:
                    draftRows.length > 1
                      ? () => {
                          unfold();
                          draft.ask(() => reorderHandle.current?.start(draft.resolve(activity.id)));
                        }
                      : undefined,
                  onDuplicate: () => {
                    unfold();
                    void duplicate(activity);
                  },
                  onDelete: () => setConfirmDelete(activity),
                  sections: sectionsOn
                    ? {
                        onAddAbove: () => {
                          unfold();
                          addSection(activity.id);
                        },
                        ...(activity.section
                          ? {
                              onTiming: () => openSheet(activity.id, 'timing'),
                              onToActivity: () => {
                                unfold();
                                toActivity(activity.id);
                              },
                            }
                          : { onConvert: () => openSheet(activity.id, 'convert') }),
                      }
                    : undefined,
                  isFirst: index === 0,
                  isLast: index === draftRows.length - 1,
                  busy,
                }
              : undefined
          }
        />
      </ActivityItem>
    );
  };

  const earlierHeader =
    elapsed > 0 ? (
      <li className="v3-ws-earlier" ref={earlierRef} data-flip="earlier">
        <button
          type="button"
          aria-expanded={!hideEarlier}
          onClick={() => {
            markRows();
            setHideEarlier((hidden) => !hidden);
          }}
        >
          {hideEarlier ? <ChevronRightIcon aria-hidden="true" className="v3-ic-s" /> : <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />}
          <span>
            <b>Earlier</b> ·{' '}
            {earlierSummary(shift ? earlier.map((row) => onViewerClock(row, shift)) : earlier)}
          </span>
          <span className="v3-ws-tog">{hideEarlier ? 'Show' : 'Hide'}</span>
        </button>
      </li>
    ) : null;

  const showTip = hint.tip && canEdit && !reorder.active;
  const nowShown = Boolean(clock && live?.schedule.dateKey === clock.dateKey && shownRows.length > 0 && clock.minutes < plannedEnd);
  // Before the service, the campus time and the first-use tip share one row above the list (Dec 2026
  // prototype). The tip never shows while the service runs, so the time line keeps its place then.
  const tipWithTime = showTip && nowShown && elapsed === 0 && clock ? formatClock(Math.floor(clock.minutes + shift)) : null;
  const nowLine =
    clock && nowShown && !tipWithTime ? (
      <li className="v3-ws-now" ref={nowRef} data-flip="now">
        <ClockIcon aria-hidden="true" className="v3-ic-s" />
        <span>{campusTimeLine(clock.minutes + shift, campusName ?? '', elapsed)}</span>
      </li>
    ) : null;

  return (
    <div className="v3-ws" data-phase={phase}>
      {header}
      {props.notice}
      {readingRow}
      <div className="v3-svc-body v3-ws-body">
        <section className="v3-tl v3-ws-tl" aria-label="Cards">
          <div className="v3-ws-inline">
            <KeyRolesDisclosure {...roleProps} aside={rsvpRow} open={disclosures.has('roles')} onToggle={() => toggleDisclosure('roles')} />
            {entitledNotes ? (
              <PreacherNotesDisclosure
                {...noteProps}
                notes={entitledNotes}
                open={disclosures.has('notes')}
                onToggle={() => toggleDisclosure('notes')}
              />
            ) : null}
            {props.saved?.notesSectionShown ? <PreacherNotesLoading failed={props.saved.notesFailed} open={disclosures.has('notes')} onToggle={() => toggleDisclosure('notes')} /> : null}
          </div>
          {showTip ? (
            <div className="v3-ws-tip" role="note" data-time={tipWithTime ? '' : undefined}>
              {tipWithTime ? <ClockIcon aria-hidden="true" className="v3-ic-s" /> : <ArrowsRightLeftIcon aria-hidden="true" className="v3-ic" />}
              <span>
                {tipWithTime ? (
                  <span className="v3-ws-tip-now">
                    <b>{tipWithTime}</b>
                    {campusName ? ` ${campusName} time` : ''} ·{' '}
                  </span>
                ) : null}
                <span>{HINT_TIPS.activities}</span>
              </span>
              <button type="button" className="v3-ws-tip-ok" onClick={hint.dismiss}>
                Got it
              </button>
            </div>
          ) : null}
          {globalTime?.strip ? (
            <p className="v3-ws-now v3-ws-tz">
              <ClockIcon aria-hidden="true" className="v3-ic-s" />
              <span>{globalTime.strip}</span>
            </p>
          ) : null}
          {/* Issue 330: the wide rows' column names, sticky under the header; hidden from assistive tech. */}
          <div className="v3-ws-cols" aria-hidden="true">
            <span>Time</span>
            <span>Activity</span>
            <span>{notesColumnLabel(view)}</span>
          </div>
          <ul className="v3-ws-list" aria-label="Service flow" ref={listRef} data-reordering={reorder.active || undefined} data-dragging={reorder.dragging || undefined}>
            {earlierHeader}
            {hideEarlier
              ? pinned >= 0
                ? [renderRow(shownRows[pinned], pinned, false)]
                : null
              : earlier.map((activity, index) => renderRow(activity, index, true))}
            {nowLine}
            {shownRows.slice(elapsed).map((activity, index) => renderRow(activity, elapsed + index, false))}
          </ul>
          {canEdit && !reorder.active ? <div className="v3-ws-add">{addControl(false)}</div> : null}
          <p className="v3-ws-end">Planned end {globalTime ? formatFavorMinutes(plannedEnd + shift) : formatClock(plannedEnd)}</p>
        </section>

        {editing && renderEditor ? (
          <aside className="v3-svc-side v3-ws-editor" aria-label="Edit activity">
            {editorNode(editing, () => {
              setEditingId(null);
              rowRefs.current.get(draft.resolve(editing.id))?.focus();
            })}
          </aside>
        ) : (
          <aside className="v3-svc-side v3-ws-side" aria-label="Service context">
            <KeyRolesSection {...roleProps} />
            {entitledNotes ? <PreacherNotesSection {...noteProps} notes={entitledNotes} /> : null}
            {props.saved?.notesSectionShown ? <PreacherNotesLoading failed={props.saved.notesFailed} /> : null}
            {changes ? <RecentChangesSection changes={changes} /> : null}
          </aside>
        )}
      </div>

      <ViewSelector value={viewId} onChange={changeView} />
      <TypeControls />
      {props.saved?.note('float')}

      <Dialog
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete?.section ? 'Delete this section?' : 'Delete this activity?'}
        footer={
          <>
            <Button onClick={() => setConfirmDelete(null)}>Cancel</Button>
            <Button
              variant="danger"
              icon={<TrashIcon aria-hidden="true" className="v3-ic" />}
              onClick={() => confirmDelete && void remove(confirmDelete)}
            >
              {confirmDelete?.section ? 'Delete section' : 'Delete activity'}
            </Button>
          </>
        }
      >
        {confirmDelete ? (
          <>
            <p>
              <b>{label(confirmDelete)}</b>
              {confirmDelete.section ? '. The activities under it stay.' : `, ${formatDuration(confirmDelete.durationMinutes)}.`}
              {/* With headings a row's length does not say what moves (a set end holds what follows): the walk does. */}
              {rows.some((row) => row.section)
                ? ` ${removalMoves(rows, confirmDelete.id, plan.serviceStartMinutes + shift)}`
                : rows[rows.length - 1]?.id !== confirmDelete.id && confirmDelete.durationMinutes > 0
                  ? ` Activities after it move ${formatShift(confirmDelete.durationMinutes)} earlier.`
                  : ''}
            </p>
            <p className="v3-muted v3-ws-after">You can bring it back with Undo while you’re on this page.</p>
          </>
        ) : null}
      </Dialog>

      {toastEl}
      {sectionSheet}
      {prep.elements}
      {!bulk && editingId === null && !reorder.active && draft.dirty ? (
        <SaveBar
          state={
            draft.saving
              ? { kind: 'saving', count: draft.count }
              : draft.conflictCount > 0
                ? { kind: 'review', review: draft.conflictCount, count: draft.count }
                : draft.failed
                  ? { kind: 'failed', count: draft.count, unanswered: draft.unanswered, outdated: draft.outdated }
                  : offline
                    ? { kind: 'offline', count: draft.count }
                    : { kind: 'changed', count: draft.count }
          }
          onCancel={() => draft.cancelTable()}
          onSave={() => void draft.save()}
          onReview={() => draft.openReview()}
        />
      ) : null}
      {draft.elements}
    </div>
  );
}
