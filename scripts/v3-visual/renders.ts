import { existsSync } from 'fs';
import { join } from 'path';

export type RenderSuite = 'rev5' | 'batch' | 'rev6';

export interface RenderViewport {
  width: number;
  height: number;
  deviceScaleFactor: number;
  hasTouch: boolean;
}

export interface RenderTarget {
  /** Canonical render id (e.g. "M01", "B03", "N01", "R6-P01"). */
  id: string;
  suite: RenderSuite;
  /** Reference PNG filename inside the suite's reference directory. */
  refFile: string;
  /** Route segment passed to /dev/v3/[render]. Null when no fixture route exists. */
  routeId: string | null;
  viewport: RenderViewport;
  /** Non-null when this render reuses another render's fixture route. */
  aliasNote?: string;
}

export interface ReferenceDirs {
  rev5: string;
  batch: string;
  rev6: string;
}

export const DEFAULT_REFERENCE_DIRS: ReferenceDirs = {
  rev5: '/Users/rico/Git/runsheet.favor.church/.scratch/runsheet-v3-design/prototype/renders',
  batch: '/Users/rico/Git/runsheet.favor.church/.scratch/runsheet-v3-batch-design/prototype/renders',
  rev6: '/Users/rico/Git/runsheet.favor.church/.scratch/runsheet-v3-rev6-design/prototype/renders',
};

const SUITE_SCRATCH_SUBDIRS: Record<RenderSuite, string> = {
  rev5: join('.scratch', 'runsheet-v3-design', 'prototype', 'renders'),
  batch: join('.scratch', 'runsheet-v3-batch-design', 'prototype', 'renders'),
  rev6: join('.scratch', 'runsheet-v3-rev6-design', 'prototype', 'renders'),
};

/**
 * Resolves reference render directories from explicit env overrides (`V3_VISUAL_*_DIR`),
 * repo-local `.scratch/` under `cwd`, or the local prototype checkout fallback.
 */
export function resolveReferenceDirs(
  cwd: string = process.cwd(),
  env: Record<string, string | undefined> = process.env,
  defaultDirs: ReferenceDirs = DEFAULT_REFERENCE_DIRS,
): ReferenceDirs {
  const resolveSuite = (suite: RenderSuite, envKey: string): string => {
    const override = env[envKey]?.trim();
    if (override) return override;
    const repoLocal = join(cwd, SUITE_SCRATCH_SUBDIRS[suite]);
    if (existsSync(repoLocal)) return repoLocal;
    if (existsSync(defaultDirs[suite])) return defaultDirs[suite];
    return repoLocal;
  };

  return {
    rev5: resolveSuite('rev5', 'V3_VISUAL_REV5_DIR'),
    batch: resolveSuite('batch', 'V3_VISUAL_BATCH_DIR'),
    rev6: resolveSuite('rev6', 'V3_VISUAL_REV6_DIR'),
  };
}

/** Fails fast when a required reference render directory does not exist. */
export function assertReferenceDirsExist(
  refs: ReferenceDirs,
  suites: readonly RenderSuite[],
): void {
  for (const suite of suites) {
    const dir = refs[suite];
    if (!existsSync(dir)) {
      throw new Error(`Reference directory for suite "${suite}" does not exist: ${dir}`);
    }
  }
}

const VP_MOBILE: RenderViewport = { width: 390, height: 844, deviceScaleFactor: 2, hasTouch: true };
const VP_SMALL: RenderViewport = { width: 320, height: 640, deviceScaleFactor: 2, hasTouch: true };
const VP_LANDSCAPE: RenderViewport = { width: 844, height: 390, deviceScaleFactor: 2, hasTouch: true };
const VP_TABLET_768: RenderViewport = { width: 768, height: 1024, deviceScaleFactor: 1, hasTouch: true };
const VP_TABLET_1024: RenderViewport = { width: 1024, height: 768, deviceScaleFactor: 1, hasTouch: false };
const VP_DESKTOP: RenderViewport = { width: 1440, height: 900, deviceScaleFactor: 1, hasTouch: false };

const REV5_FILES = [
  'D01-home-planner-who-serves.png',
  'D02-home-volunteer.png',
  'D03-roster.png',
  'D04-services.png',
  'D05-timeline.png',
  'D06-editor-duration-ripple.png',
  'D07-bulk-edit.png',
  'D08-bulk-save-failed.png',
  'D09-runsheet.png',
  'D10-version-history.png',
  'D12-field-conflict.png',
  'D13-view-only-broadcast.png',
  'D14-remote-change-arrives.png',
  'D15-sign-in.png',
  'D16-keyboard-focus-ring.png',
  'D17-sidebar-collapsed.png',
  'D18-new-schedule-weekly.png',
  'D19-services-templates.png',
  'D20-runsheet-earlier-collapsed.png',
  'D21-sidebar-collapsing-mid.png',
  'D22-sidebar-collapsed-rest.png',
  'D23-sidebar-collapsed-logo-hover.png',
  'M01-home-volunteer.png',
  'M02-home-planner-who-serves.png',
  'M03-home-view-only.png',
  'M04-home-planner-no-assignments.png',
  'M05-roster.png',
  'M06-assignment-pending.png',
  'M07-decline-reason-error.png',
  'M08-response-sending.png',
  'M09-response-failed.png',
  'M10-offline-home.png',
  'M11-roster-filter-empty.png',
  'M12-services.png',
  'M13-new-service-error.png',
  'M14-timeline.png',
  'M15-activity-expanded.png',
  'M16-view-popover.png',
  'M17-view-lighting.png',
  'M18-roles-rock-linked.png',
  'M19-roles-not-linked.png',
  'M20-roles-rock-unavailable.png',
  'M21-editor.png',
  'M22-editor-offline.png',
  'M23-more-menu.png',
  'M24-offline-pending.png',
  'M25-reconnect-strip.png',
  'M26-reconcile.png',
  'M27-reconcile-failed.png',
  'M28-access-changed.png',
  'M29-runsheet-during.png',
  'M30-runsheet-audio-view.png',
  'M31-runsheet-before.png',
  'M32-runsheet-none-today.png',
  'M33-loading.png',
  'M34-empty-runsheet.png',
  'M35-error.png',
  'M36-no-access.png',
  'M37-song.png',
  'M38-share.png',
  'M39-delete-activity.png',
  'M40-version-history.png',
  'M41-copy-changes.png',
  'M42-account-prototype-controls.png',
  'M43-sign-in.png',
  'M44-sign-in-access-check-failed.png',
  'M45-sign-in-no-access.png',
  'M46-new-service-schedules.png',
  'M47-new-schedule-one-time.png',
  'M48-new-schedule-weekly-errors.png',
  'M49-new-schedule-rock-failed.png',
  'M50-new-service-no-schedule-permission.png',
  'M51-templates-list.png',
  'M52-new-template.png',
  'M53-template-more-menu.png',
  'M54-template-settings.png',
  'M55-template-delete.png',
  'M56-runsheet-earlier-collapsed.png',
  'M57-runsheet-earlier-shown.png',
  'S01-320-home.png',
  'S02-320-timeline.png',
  'T01-768-home.png',
  'T02-768-editor.png',
  'T03-1024-timeline.png',
  'T04-1024-editor.png',
  'T05-1024-roster.png',
  'T06-1024-sidebar-collapsed.png',
] as const;

const BATCH_FILES = [
  'B01-create-for-options.png',
  'B02-all-sessions-preview.png',
  'B03-all-sessions-some-exist.png',
  'B04-all-sessions-nothing-to-create.png',
  'B05-upcoming-dates-preview.png',
  'B06-upcoming-count-error.png',
  'B07-creating-progress.png',
  'B08-result-created.png',
  'B09-result-partial-failure.png',
  'B10-result-nothing-created.png',
  'B11-offline-options.png',
  'B12-grow-course-sessions.png',
  'B13-services-after-batch.png',
  'B14-320-upcoming-some-exist.png',
  'B15-upcoming-top-of-block.png',
  'BD01-all-sessions-preview.png',
  'BD02-upcoming-dates.png',
  'BD03-creating-progress.png',
  'BD04-result-partial-failure.png',
  'BD05-result-created.png',
  'BT01-768-all-sessions.png',
  'N01-rail-desktop-home.png',
  'N02-rail-1024.png',
  'N03-rail-collapsed.png',
  'N04-sign-in-no-access.png',
  'N05-sign-in-desktop.png',
  'N06-sign-in-no-access-desktop.png',
  'N07-home-phone.png',
] as const;

const REV6_FILES = [
  'R6-D01-running-read-first.png',
  'R6-D02-editing-on-activity-actions.png',
  'R6-D03-editing-activity-editor.png',
  'R6-D04-bulk-running.png',
  'R6-D05-bulk-team-lighting.png',
  'R6-D06-bulk-cell-focus.png',
  'R6-D07-bulk-upcoming.png',
  'R6-D08-volunteer-running.png',
  'R6-D09-past-service.png',
  'R6-D10-template-bulk.png',
  'R6-D11-service-picker.png',
  'R6-D12-bulk-save-failed.png',
  'R6-D13-keyboard-focus-edit.png',
  'R6-D14-finish-editing-toast.png',
  'R6-D15-upcoming-timeline.png',
  'R6-E01-home-entry.png',
  'R6-E02-roster-entry.png',
  'R6-E03-services-entry.png',
  'R6-E04-batch-result-entry.png',
  'R6-E05-batch-result-opens-workspace.png',
  'R6-G01-bulk-upcoming.png',
  'R6-G02-bulk-running-editing.png',
  'R6-G03-bulk-scrolled-sideways.png',
  'R6-G04-bulk-end-footer.png',
  'R6-G05-bulk-text-cell-keyboard.png',
  'R6-G06-bulk-number-cell-keyboard.png',
  'R6-G07-bulk-cell-saving.png',
  'R6-G08-bulk-long-text-cell-grows.png',
  'R6-G09-bulk-team-audio.png',
  'R6-G10-bulk-team-platform.png',
  'R6-G11-bulk-view-popover.png',
  'R6-G12-bulk-offline-pending.png',
  'R6-G13-bulk-save-failed.png',
  'R6-G14-bulk-campus-time-line.png',
  'R6-G15-bulk-view-only-cell-hint.png',
  'R6-G16-bulk-add-activity.png',
  'R6-G17-320-bulk.png',
  'R6-G18-320-bulk-keyboard.png',
  'R6-G19-landscape-bulk.png',
  'R6-G20-landscape-bulk-keyboard.png',
  'R6-P01-running-read-first-opens-at-now.png',
  'R6-P02-running-read-first-top.png',
  'R6-P03-read-first-activity-expanded-no-edit-actions.png',
  'R6-P04-editing-on-live-context-kept.png',
  'R6-P05-editing-on-activity-actions.png',
  'R6-P06-finish-editing-back-to-read-first.png',
  'R6-P07-read-first-menu.png',
  'R6-P08-editing-menu.png',
  'R6-P09-service-picker.png',
  'R6-P10-picker-upcoming-service-editing-available.png',
  'R6-P11-read-first-earlier-collapsed.png',
  'R6-P12-volunteer-running.png',
  'R6-P13-volunteer-audio-view.png',
  'R6-P14-upcoming-planner.png',
  'R6-P15-past-service.png',
  'R6-P16-ended-today.png',
  'R6-P17-template.png',
  'R6-P18-no-service-today.png',
  'R6-P19-loading.png',
  'R6-P20-brisbane-read-first-roles-as-text.png',
  'R6-P21-offline-read-first-pending.png',
  'R6-P22-finish-editing-offline-pending-kept.png',
  'R6-P23-reconnect-conflicts-read-first.png',
  'R6-P24-history-read-first-no-restore.png',
  'R6-P25-key-roles-editing.png',
  'R6-P26-view-lighting-read-first.png',
  'R6-P27-clock-after-next-service-live.png',
  'R6-P28-clock-before-all-upcoming.png',
  'R6-S01-320-read-first.png',
  'R6-S02-320-editing.png',
  'R6-T01-768-read-first.png',
  'R6-T02-768-bulk-team-screens.png',
  'R6-T03-768-bulk-keyboard.png',
  'R6-T04-1024-editing-timeline.png',
  'R6-T05-1024-bulk.png',
  'R6-T06-1024-read-first.png',
] as const;

const R6_ENTRY_ALIASES: Record<string, { routeId: string; note: string }> = {
  'R6-E01': { routeId: 'M02', note: 'Entry screen documented in live-edit/fixtures: Home (M02)' },
  'R6-E02': { routeId: 'M05', note: 'Entry screen documented in live-edit/fixtures: Roster (M05)' },
  'R6-E03': { routeId: 'M12', note: 'Entry screen documented in live-edit/fixtures: Services (M12)' },
  'R6-E04': { routeId: 'B08', note: 'Entry screen documented in live-edit/fixtures: Batch result sheet (B08)' },
};

/** Extracts the canonical render id prefix from a reference screenshot filename. */
export function renderIdFromFilename(filename: string): string {
  const match = /^(R6-[A-Z]\d+|BD\d+|BT\d+|B\d+|N\d+|D\d+|M\d+|S\d+|T\d+)-/.exec(filename);
  if (!match) {
    throw new Error(`Unrecognized render filename: ${filename}`);
  }
  return match[1];
}

/** Resolves the reference viewport for any render id across rev5, batch, and rev6 suites. */
export function viewportForRenderId(id: string): RenderViewport {
  if (/^R6-G(?:19|20)$/.test(id)) return VP_LANDSCAPE;
  if (/^(?:S\d+|B14|R6-S\d+|R6-G(?:17|18))$/.test(id)) return VP_SMALL;
  if (/^(?:BT01|T0[12]|R6-T0[123])$/.test(id)) return VP_TABLET_768;
  if (/^(?:N02|T0[3-6]|R6-T0[456])$/.test(id)) return VP_TABLET_1024;
  if (/^(?:D\d+|BD\d+|N0[1356]|R6-D\d+)$/.test(id)) return VP_DESKTOP;
  if (/^(?:M\d+|B\d+|N0[47]|R6-P\d+|R6-G\d+|R6-E\d+)$/.test(id)) return VP_MOBILE;
  throw new Error(`Unknown render id viewport mapping: ${id}`);
}

/** Builds the complete, deterministic render manifest for all 3 suites (192 targets). */
export function buildRenderManifest(): RenderTarget[] {
  const targets: RenderTarget[] = [];

  for (const refFile of REV5_FILES) {
    const id = renderIdFromFilename(refFile);
    targets.push({
      id,
      suite: 'rev5',
      refFile,
      routeId: id,
      viewport: viewportForRenderId(id),
    });
  }

  for (const refFile of BATCH_FILES) {
    const id = renderIdFromFilename(refFile);
    targets.push({
      id,
      suite: 'batch',
      refFile,
      routeId: id,
      viewport: viewportForRenderId(id),
    });
  }

  for (const refFile of REV6_FILES) {
    const id = renderIdFromFilename(refFile);
    const alias = R6_ENTRY_ALIASES[id];
    targets.push({
      id,
      suite: 'rev6',
      refFile,
      routeId: alias ? alias.routeId : id,
      viewport: viewportForRenderId(id),
      aliasNote: alias?.note,
    });
  }

  return targets;
}

// ---- Issue 351 (R7): the Bulk edit scenes. Shared registry: add your own scenes below, one per line. ----

/** Where the R7 design's captures live: <size>-<scene>.png at three sizes. */
export const R7_REFERENCE_DIR = '/Users/rico/.local/share/favor-design/351-bulk-edit/r7/evidence';

export const R7_SIZES = {
  desktop: { prefix: 'desktop-1440', viewport: VP_DESKTOP },
  tablet: { prefix: 'tablet-820', viewport: { width: 820, height: 1180, deviceScaleFactor: 1, hasTouch: true } },
  mobile: { prefix: 'phone-390', viewport: { width: 390, height: 844, deviceScaleFactor: 1, hasTouch: true } },
} as const satisfies Record<string, { prefix: string; viewport: RenderViewport }>;

/** T1 (cell selection and editing). Baseline is compared for footprint only, not as a visual target. */
export const R7_SCENES = ['grid', 'selected-cell', 'text-editor', 'duration', 'baseline'] as const;

export interface R7Target {
  /** e.g. "R7-selected-cell". */
  id: string;
  /** Route segment for /dev/v3/[render]. */
  routeId: string;
  scene: string;
  size: keyof typeof R7_SIZES;
  /** Reference PNG inside R7_REFERENCE_DIR. */
  refFile: string;
  viewport: RenderViewport;
}

/** One target per scene and size, in scene order, for the R7 scenes given (all of this registry by default). */
export function buildR7Targets(scenes: readonly string[] = R7_SCENES): R7Target[] {
  return scenes.flatMap((scene) =>
    (Object.keys(R7_SIZES) as Array<keyof typeof R7_SIZES>).map((size) => ({
      id: `R7-${scene}`,
      routeId: `R7-${scene}`,
      scene,
      size,
      refFile: `${R7_SIZES[size].prefix}-${scene}.png`,
      viewport: R7_SIZES[size].viewport,
    })),
  );
}

/** T6 (songs, links, viewer and save states). */
export const R7_T6_SCENES = [
  'song-search',
  'attach-link',
  'link-chip',
  'viewer',
  'empty-table',
  'long-content',
  'saving',
  'failed-save',
  'conflict',
] as const;

/** The slice scenes in between: the workspace bar's tools, People, the cell menu and the row actions, zoom. */
export const R7_BAR_SCENES = ['table-undo-redo', 'text-colour', 'highlight', 'live-service'] as const;
export const R7_PEOPLE_SCENES = ['people-editor', 'people-loading', 'people-no-results', 'people-error', 'people-offline'] as const;
export const R7_MENU_SCENES = ['cell-menu', 'row-actions', 'delete-confirm', 'drag-reorder'] as const;
export const R7_ZOOM_SCENES = ['200-zoom', '200-zoom-unpinned', 'fit-whole-table', 'zoomed-out'] as const;

/** T7: all 31 scenes of the design (30 designed scenes and Baseline) in the order of the slices. */
export const R7_ALL_SCENES = [
  ...R7_SCENES,
  ...R7_BAR_SCENES,
  ...R7_PEOPLE_SCENES,
  ...R7_MENU_SCENES,
  ...R7_ZOOM_SCENES,
  ...R7_T6_SCENES,
] as const;

/**
 * Issue 520: Key roles stays while a cell is edited under 900, so these scenes differ from the stamped R7 captures on purpose.
 * They are compared with captures of the 520 build, kept in the repo; the stamped originals stay where they are, unchanged.
 */
export const R7_520_REFERENCE_DIR = join(__dirname, '../../docs/v3/520-table-scroll/r7');
export const R7_520_SCENES: readonly string[] = ['text-editor', 'duration', 'text-colour', 'highlight', 'attach-link', 'long-content'];
export const R7_520_SIZES: ReadonlyArray<keyof typeof R7_SIZES> = ['tablet', 'mobile'];

export const hasR7520Reference = (target: Pick<R7Target, 'scene' | 'size'>) => R7_520_SCENES.includes(target.scene) && R7_520_SIZES.includes(target.size);

/** The picture a target is compared with: in `dir` when one is given, else the 520 capture for its scenes and the stamped one for the rest. */
export const r7ReferencePath = (target: Pick<R7Target, 'scene' | 'size' | 'refFile'>, dir?: string) =>
  join(dir ?? (hasR7520Reference(target) ? R7_520_REFERENCE_DIR : R7_REFERENCE_DIR), target.refFile);

/** Baseline is today's Bulk edit: it is compared for footprint only (R7 DESIGN W1), never as a visual target. */
export const R7_FOOTPRINT_SCENE = 'baseline';

/** The 30 scenes compared to the design's captures as targets. */
export const R7_TARGET_SCENES: readonly string[] = R7_ALL_SCENES.filter((scene) => scene !== R7_FOOTPRINT_SCENE);
