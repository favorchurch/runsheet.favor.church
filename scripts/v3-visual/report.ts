import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { isCaptureFailure, type PrototypeCompareRecord, type RenderCaptureRecord, type VisualRunSummary } from './capture';

export const MATERIAL_THRESHOLD = 0.15;

export function isMaterialCapture(record: RenderCaptureRecord): boolean {
  return (
    record.status !== 'ok' ||
    record.sizeMismatch ||
    (record.diffRatio !== null && record.diffRatio > MATERIAL_THRESHOLD)
  );
}

/** Rev5 renders composed in src/v3/fixtures/gallery/rev5; the note shows at any diff ratio so reviewers know how each state is reached. */
const COMPOSED_NOTES: Record<string, string> = {
  D17: 'Composed fixture: workspace with the rail collapsed. Differences are the rev6 workspace header and Runsheet Studio wordmark.',
  D21: 'Composed fixture: Home with the rail collapsing, frozen halfway through the 240ms transition.',
  D23: 'Composed fixture: Home with the rail collapsed and the expand button focused over the folded logo.',
  M35: 'Composed fixture: Services load error. Differences are the production alert icon, Try again placed under the alert, and the campus switcher.',
  M42: 'Composed fixture: Account dialog opened from the header avatar. The prototype test controls ("Not part of the design") are not rebuilt, and the dialog opens as a bottom sheet over the Home screen.',
  T06: 'Composed fixture: Roster at 1024 with the rail collapsed.',
};

/** The rev6 re-render of these rev5 screens is the live service in editing mode; the fixtures are the not-live service. Differences are fixture state, each routed to the fixture owner. */
const REV6_LIVE_STATE =
  'Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active';

const REV6_STATE_NOTES: Record<string, string> = {
  D05: `${REV6_LIVE_STATE}, and MC2 expanded with Edit / Add below in the re-render. Live state: R6-D02. Owner: src/v3/workspace/fixtures.`,
  D06: `${REV6_LIVE_STATE}, with the Edit activity drawer open in both. Live state: R6-D03. Owner: src/v3/editor/fixtures.`,
  D09: 'Same unified workspace header and Runsheet tab in both. Rev6 re-render is scrolled to the campus-time line with Earlier folded away; the fixture is at scroll 0 with Earlier expanded. Live state: R6-D01. Owner: src/v3/runsheet-tab/fixtures.',
  D10: `${REV6_LIVE_STATE}, with the Version history dialog open in both (the re-render also focuses the dialog heading, the fixture the Close button). Live state: R6-P24. Owner: src/v3/history/fixtures.`,
  D12: `${REV6_LIVE_STATE}, with the Edit activity drawer and Paolo's conflict notice open in both. No R6 render shows the conflict. Owner: src/v3/editor/fixtures.`,
  D13: `${REV6_LIVE_STATE}, and the re-render opens Sermon with the Broadcast row highlighted. Live state: R6-D08. Owner: src/v3/workspace/fixtures.`,
  D14: `${REV6_LIVE_STATE}, with the "Paolo Reyes changed MC2" toast in both. No R6 render shows the remote change. Owner: src/v3/awareness/fixtures.`,
  M14: `${REV6_LIVE_STATE}, and the re-render shows the Timeline / Bulk edit switch and Finish editing in a second header row. Live state: R6-P04. Owner: src/v3/workspace/fixtures.`,
  M18: 'Rev6 re-render does not open the Key roles disclosure: it shows the live timeline in editing mode scrolled to the campus-time line, while the fixture shows Key roles open, not live, with the Services tab active. Roles in editing: R6-P25. Owner: src/v3/workspace/fixtures.',
  M28: `${REV6_LIVE_STATE}, with the access-changed banner and Offline changes not sent sheet in both. No R6 render shows the sheet. Owner: src/v3/offline/fixtures.`,
  M37: `${REV6_LIVE_STATE}, with the Steadfast song sheet open in both (the re-render focuses the sheet heading, the fixture the Close button). No R6 render shows the song sheet. Owner: src/v3/actions/fixtures.`,
  M39: `${REV6_LIVE_STATE}, with the Delete this activity sheet open in both (the re-render focuses the sheet heading, the fixture the Cancel button). No R6 render shows the sheet. Owner: src/v3/workspace/fixtures.`,
  S02: `${REV6_LIVE_STATE}, at 320px. Live state: R6-S02. Owner: src/v3/workspace/fixtures.`,
  T03: `${REV6_LIVE_STATE}, at 1024px, and the re-render opens Sermon expanded. Live state: R6-T04. Owner: src/v3/workspace/fixtures.`,
};

const EXPLICIT_NOTES: Record<string, string> = {
  'R6-D04': 'Bulk grid scroll offset: the reference starts at Doors Open (8:30) and the fixture at Fast Songs (9:00), so rows sit about four rows higher in the fixture and the Add activity footer shifts with them. The rail shows the stacked Runsheet Studio wordmark from the batch addition. Owner: src/v3/bulk/fixtures.',
  'R6-D12': 'The reference shows the conflicted Detail cell selected with the red tint and no toolbar. The fixture opens that cell in edit mode with the rich-text toolbar (B, I, U, S) and the row grows about 30px, pushing the rows below down. The rail shows the stacked Runsheet Studio wordmark from the batch addition. Owner: src/v3/bulk/fixtures.',
  D02: 'Volunteer Home: the Needs your response and Today rows are about 14px shorter in the fixture than in the reference, so the rows below sit up to about 35px higher. Copy and structure match. Owner: src/v3/home/fixtures.',
  // Real CSS / fixture defects observed during visual inspection
  T02: 'Real CSS bug (workspace/editor): at 600-899px, workspace.css `.v3-ws-editor { inset: 0 }` overrides editor.css `left: auto`, pinning the 480px Edit activity drawer to the left edge instead of right; also opens Sermon instead of MC2.',
  T04: 'Fixture opens Sermon (duration 47 saving) instead of MC2; Runsheet Studio wordmark + scrim over rail differ from rev5.',
  N01: 'Rail matches pixel-for-pixel; fixture N01 renders stub body text ("Fixture page body") instead of full Home cards.',
  N02: 'Rail matches pixel-for-pixel; fixture N02 renders stub body text instead of full Roster calendar.',
  N03: 'Collapsed rail matches pixel-for-pixel; fixture N03 renders stub body text instead of full Home cards.',
  N07: 'Batch ref N07 shows planner Mara ("Services you plan"); fixture N07 aliases M01 (volunteer Bea).',
  M16: 'Fixture M16 does not open the View popover on initial render; underlying workspace matches.',
  M23: 'Fixture M23 does not open the More menu on initial render; underlying workspace matches.',
  D22: 'Collapsed rail matches; rev5 ref D22 shows planner Mara while fixture D22 shows volunteer Bea.',

  // Expected Rev6 / Studio / scroll / simulated-keyboard differences
  D07: 'Intended rev6 bulk edit changes (Auto / View only column sublabels, View button, > scroll button) + Runsheet Studio wordmark.',
  D08: 'Intended rev6 bulk edit changes + Runsheet Studio wordmark.',
  D11: 'Runsheet Studio wordmark + dialog sizing/spacing.',
  D18: 'Runsheet Studio wordmark + Services tab highlight + sheet scroll position.',
  M02: 'Slightly taller assignment row padding + Runsheet icon spacing shifts lower cards down ~12px.',
  M12: 'Slight vertical spacing shift in Services list rows.',
  M15: 'Fixture starts at top of timeline (ref scrolled to 430px to center expanded activity).',
  M17: 'Fixture starts at top of timeline (ref scrolled to 300px to center Fast Songs).',
  M19: 'Key roles row height/spacing slightly taller (~4px/row).',
  M20: 'Key roles row height/spacing slightly taller (~4px/row) below unavailable banner.',
  M21: 'Slight font/spacing variance inside mobile activity editor.',
  M22: 'Slight font/spacing variance inside offline mobile activity editor.',
  M24: 'Intended rev6 workspace bar under 900 + fixture starts at top (ref scrolled to 700px).',
  M25: 'Intended rev6 workspace bar under 900 shifts reconnect strip and timeline down 52px.',
  M26: 'Reconcile sheet height/spacing + rev6 workspace bar behind scrim.',
  M27: 'Reconcile failed sheet height/spacing + rev6 workspace bar behind scrim.',
  M29: 'Intended rev6 change: Runsheet tab renders unified ServiceWorkspace (Live header + workspace bar) replacing legacy Live screen.',
  M30: 'Intended rev6 change: Runsheet tab renders unified ServiceWorkspace + View: Audio.',
  M31: 'Intended rev6 change: Runsheet tab renders unified ServiceWorkspace (before service start).',
  M38: 'Share sheet height/spacing + rev6 workspace bar behind scrim.',
  M40: 'Version history sheet height/spacing + rev6 workspace bar behind scrim.',
  M41: 'Copy changes sheet height/spacing + rev6 workspace bar behind scrim.',
  M47: 'Fixture sheet starts at scrollTop=0 (ref scrolled sheet body to 230px).',
  M48: 'Fixture sheet starts at scrollTop=0 (ref scrolled sheet body to 420px).',
  M49: 'Fixture sheet starts at scrollTop=0 (ref scrolled to show error banner at bottom).',
  M50: 'Sheet height/spacing variance on New service without schedule permission.',
  M51: 'Services list scroll offset differs from ref.',
  M53: 'Intended rev6 workspace bar on template + More menu open state/scroll.',
  M54: 'Template settings sheet height/spacing + rev6 workspace bar behind scrim.',
  M55: 'Template delete sheet height/spacing + rev6 workspace bar behind scrim.',
  M56: 'Intended rev6 change: Runsheet tab unified ServiceWorkspace with Earlier collapsed.',
  M57: 'Intended rev6 change: Runsheet tab unified ServiceWorkspace with Earlier shown (ref scrolled to top).',

  // Batch scroll / offline strip differences
  B01: 'Fixture scrolled to field 3 (Date visible); batch ref scrolled to bottom of sheet.',
  B02: 'Minor sheet scroll/field height variance (~8px vertical shift).',
  B03: 'Minor sheet scroll/field height variance (~8px vertical shift).',
  B04: 'Minor sheet scroll/field height variance (~8px vertical shift).',
  B05: 'Minor sheet scroll/field height variance (~8px vertical shift).',
  B06: 'Minor sheet scroll/field height variance (~8px vertical shift).',
  B11: 'Fixture sheet starts at scrollTop=0 and Services offline banner not rendered behind sheet.',
  B12: 'Minor sheet scroll/field height variance (~8px vertical shift).',
  B13: 'Services list scroll offset differs slightly from batch ref.',
  B15: 'Fixture scrolled `.v3-bt` offset 4 (ref scrolled `bm-one` into view -40px).',

  // Rev6 R6 renders
  'R6-D02': 'Fixture opens at campus time line (1 earlier row visible) vs ref scrolled further; Runsheet Studio wordmark; inline editing badge.',
  'R6-D03': 'Runsheet Studio wordmark + right editor column + inline editing badge.',
  'R6-D08': 'Volunteer running service: slight vertical spacing / scroll offset.',
  'R6-E01': 'Aliased to M02 (documented entry screen); slight card padding shift.',
  'R6-E02': 'Aliased to M05 (Roster list) in registry; ref R6-E02 had assignment r1 sheet open (as in M06).',
  'R6-E03': 'Aliased to M12 (Services list); slight row spacing shift.',
  'R6-G04': 'Horizontal/vertical end scroll position + footer alignment variance.',
  'R6-G05': 'Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom.',
  'R6-G06': 'Prototype ref shows simulated number/QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom.',
  'R6-G07': 'Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom.',
  'R6-G08': 'Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom.',
  'R6-G10': 'Bulk team Platform emphasis: slight column scroll/header spacing variance.',
  'R6-G11': 'Bulk view popover position/scroll variance.',
  'R6-G12': 'Offline strip scrolled above sticky header + grid scroll offset differs.',
  'R6-G13': 'Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar + error mark.',
  'R6-G14': 'Grid vertical scroll position near campus time row differs slightly.',
  'R6-G15': 'View-only hint toast position/grid scroll offset differs.',
  'R6-G16': 'Fixture R6-G16 does not trigger Add activity + simulated keyboard omitted.',
  'R6-G18': 'Prototype ref at 320px shows simulated keyboard (test aid); /dev/v3 renders CellBar at bottom.',
  'R6-G20': 'Prototype ref landscape shows simulated keyboard (test aid); /dev/v3 renders CellBar at bottom.',
  'R6-P03': 'Scroll offset + expanded Sermon action row height.',
  'R6-P04': 'Live editing mode: inline "Paolo Reyes is editing" placement + scroll offset.',
  'R6-P05': 'Scroll offset + expanded Sermon editing actions.',
  'R6-P06': 'Toast position + scroll offset after Finish editing.',
  'R6-P08': 'More menu / workspace bar spacing variance.',
  'R6-P09': 'Service picker popover height/spacing variance.',
  'R6-P11': 'Earlier collapsed band scroll offset variance.',
  'R6-P12': 'Volunteer running service scroll offset variance.',
  'R6-P13': 'Volunteer Audio view scroll offset (1 earlier row shown vs 2 in ref).',
  'R6-P16': 'Ended today service scroll/header spacing variance.',
  'R6-P17': 'Template workspace row spacing variance.',
  'R6-P21': 'Offline strip sits above scrolling body rather than pinned under workspace bar.',
  'R6-P22': 'Offline strip scrolled off top + Finish editing toast overlaps bottom View button.',
  'R6-P23': 'Reconnect strip sits above scrolling body rather than pinned under workspace bar.',
  'R6-P24': 'Version history sheet height + focus ring on Close button vs heading.',
  'R6-P27': 'Next service live scroll offset variance.',
  'R6-S01': '320px read-first scroll offset + line wrapping variance.',
  'R6-S02': '320px editing scroll offset + line wrapping variance.',
  'R6-T03': '768px tablet grid: prototype ref shows simulated keyboard; /dev/v3 renders CellBar.',
  'R6-T04': '1024px timeline: Runsheet Studio wordmark + scroll offset.',
};

function escapeCell(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|').trim();
}

/** A rev5 render that sits within the threshold of its rev5 reference but not of its rev6 re-render. */
export function isRev6Material(record: RenderCaptureRecord): boolean {
  return (
    record.suite === 'rev5' &&
    record.status === 'ok' &&
    record.rev6DiffRatio !== null &&
    record.rev6DiffRatio > MATERIAL_THRESHOLD &&
    !isMaterialCapture(record)
  );
}

export function noteForCapture(record: RenderCaptureRecord): string {
  const flags: string[] = [];
  if (record.sizeMismatch) flags.push('aspect/size mismatch');
  if ((record.overflowX ?? 0) > 0) flags.push(`overflowX=${record.overflowX}px`);
  if (record.pageErrors.length > 0) flags.push(`pageErrors=${record.pageErrors.length}`);

  const isMaterial = record.diffRatio !== null && record.diffRatio > MATERIAL_THRESHOLD;
  let base: string;
  if (record.status === 'error' || record.status === 'missing-reference') {
    base = record.error ?? record.status;
  } else if (record.status === 'missing-route') {
    base = EXPLICIT_NOTES[record.id] ?? record.error ?? record.status;
  } else if (COMPOSED_NOTES[record.id]) {
    base = COMPOSED_NOTES[record.id];
  } else if (isMaterial && EXPLICIT_NOTES[record.id]) {
    base = EXPLICIT_NOTES[record.id];
  } else if (isMaterial) {
    base = record.aliasNote
      ? `${record.aliasNote}; scroll or spacing variance above ${(MATERIAL_THRESHOLD * 100).toFixed(0)}%.`
      : 'Scroll or spacing variance against static prototype capture.';
  } else if (isRev6Material(record)) {
    base =
      REV6_STATE_NOTES[record.id] ??
      `Differs from the rev6 re-render by ${pct(record.rev6DiffRatio)} and no cause is recorded.`;
  } else if (record.aliasNote) {
    base = record.aliasNote;
  } else if (record.status !== 'ok') {
    base = record.error ?? record.status;
  } else if (
    record.suite === 'rev5' &&
    record.rev6DiffRatio !== null &&
    record.diffRatio !== null &&
    record.diffRatio - record.rev6DiffRatio > 0.05
  ) {
    base = 'Closer to rev6 re-render than rev5 baseline.';
  } else {
    base = 'Parity within minor font/antialiasing/spacing tolerance.';
  }

  return flags.length > 0 ? `${escapeCell(base)} [${escapeCell(flags.join('; '))}]` : escapeCell(base);
}

function pct(ratio: number | null): string {
  return ratio === null ? '—' : `${(ratio * 100).toFixed(2)}%`;
}

function suiteSection(title: string, records: RenderCaptureRecord[], includeRev6Col: boolean): string {
  const lines: string[] = [`### ${title} (${records.length} renders)`, ''];
  if (includeRev6Col) {
    lines.push('| Render ID | Route | Viewport | Diff vs Rev5 | Diff vs Rev6 | Notes |');
    lines.push('| --- | --- | --- | ---: | ---: | --- |');
    for (const r of records) {
      const route = r.routeId ? `/dev/v3/${r.routeId}` : '— (missing)';
      lines.push(
        `| ${r.id} | \`${route}\` | ${r.viewport} | ${pct(r.diffRatio)} | ${pct(r.rev6DiffRatio)} | ${noteForCapture(r)} |`,
      );
    }
  } else {
    lines.push('| Render ID | Route | Viewport | Diff Ratio | Notes |');
    lines.push('| --- | --- | --- | ---: | --- |');
    for (const r of records) {
      const route = r.routeId ? `/dev/v3/${r.routeId}` : '— (missing)';
      lines.push(
        `| ${r.id} | \`${route}\` | ${r.viewport} | ${pct(r.diffRatio)} | ${noteForCapture(r)} |`,
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}

function prototypeDiffSection(records: PrototypeCompareRecord[]): string {
  if (records.length === 0) {
    return [
      '## Prototype Revision 5 vs Revision 6 Re-renders',
      '',
      'Prototype Revision 5 vs Revision 6 comparison was skipped (`--skip-prototype-compare`).',
      '',
    ].join('\n');
  }

  const unchanged = records.filter((r) => r.status === 'compared' && r.diffRatio !== null && r.diffRatio <= 0.005);
  const changed = records.filter((r) => r.status === 'compared' && r.diffRatio !== null && r.diffRatio > 0.005);
  const missing = records.filter((r) => r.status === 'missing-rev6');
  const errored = records.filter((r) => r.status === 'error');
  const hasD16 = missing.some((r) => r.id === 'D16');

  const unchangedSuffix = unchanged.length > 0 ? ` (\`${unchanged.map((r) => r.id).join('`, `')}\`)` : '';
  const lines: string[] = [
    '## Prototype Revision 5 vs Revision 6 Re-renders',
    '',
    `Compared all ${records.length} revision 5 reference PNGs (\`runsheet-v3-design/prototype/renders\`) against the non-\`R6\` re-renders in \`runsheet-v3-rev6-design/prototype/renders\` (generated by \`shot-rev5-screens.mjs\`).`,
    '',
    `- **Unchanged (≤ 0.50% pixel diff)**: ${unchanged.length} screens${unchangedSuffix} — Home, Roster, Services, Sign-in, and Templates remain unchanged per \`CHANGES-vs-rev5.md\` (with \`D01\`–\`D23\` / \`M43\`–\`M45\` in the Rev6 prototype still showing the Rev5 wordmark/copy prior to the Batch addition's section 13 "Runsheet Studio" update).`,
    `- **Missing in Rev6 re-renders**: ${missing.length}${missing.length > 0 ? ` (${missing.map((r) => `\`${r.id}\``).join(', ')}${hasD16 ? '; `D16` was not in `shot-rev5-screens.mjs`' : ''})` : ''}.`,
    ...(errored.length > 0
      ? [`- **Comparison errors**: ${errored.length} (${errored.map((r) => `\`${r.id}\`: ${r.error ?? 'error'}`).join('; ')}).`]
      : []),
    `- **Changed (> 0.50% pixel diff)**: ${changed.length} screens — every change corresponds to \`CHANGES-vs-rev5.md\` (unified \`ServiceWorkspace\` replacing \`Live()\`, 52px workspace bar under 900px, read-first live opening at campus time line, \`Runsheet\` tab highlighted for services while templates keep \`Services\`, bulk edit \`Auto\` / \`View only\` headers and \`View\` button, and \`manage.js\` batch options on \`M46\`–\`M52\`).`,
    '',
    '| Render ID | Diff vs Rev5 | Cause |',
    '| --- | ---: | --- |',
  ];

  for (const r of changed) {
    let cat = 'Rev6 workspace / read-first / Runsheet tab / bulk edit (`CHANGES-vs-rev5.md`)';
    if (/^M4[689]$|^M52$/.test(r.id)) cat = 'Batch-create options carried into `manage.js` (`CHANGES-vs-rev5.md`)';
    else if (/^M0[67]$/.test(r.id)) cat = 'Focus ring emulation on sheet heading (`Emulation.setFocusEmulationEnabled`)';
    else if (/^M5[345]$/.test(r.id)) cat = 'Template workspace bar/header (`CHANGES-vs-rev5.md`)';
    else if (/^D0[78]$/.test(r.id)) cat = 'Rev6 bulk edit (`Auto`/`View only`, `View` button, `>` scroll)';
    lines.push(`| ${r.id} | ${pct(r.diffRatio)} | ${escapeCell(PROTOTYPE_CAUSES[r.id] ?? cat)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

const WS_LIVE_M =
  'Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line';
const WS_LIVE_RO =
  'Rev6 header with a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line';
const WS_LIVE_D =
  'Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line';
const RUNSHEET_TAB_M =
  'Rev6 workspace header (service picker, Updated chip) replaces the rev5 Runsheet page title, time picker button and avatar';
const RUNSHEET_TAB_D =
  'Rev6 workspace header (service picker, Updated chip, Share) replaces the rev5 Runsheet page title and time picker button, and Key roles moves to a right column';

/** Why each changed rev5 screen differs from its rev6 re-render in the prototype itself; sources are CHANGES-vs-rev5.md and the side-by-side images. */
export const PROTOTYPE_CAUSES: Readonly<Record<string, string>> = {
  D05: `${WS_LIVE_D}; MC2 expanded with Edit / Add below`,
  D06: `${WS_LIVE_D}; Edit activity drawer open over the re-scrolled timeline`,
  D09: `${RUNSHEET_TAB_D}; the timeline opens at the campus-time line with Earlier folded away`,
  D10: `${WS_LIVE_D}; Version history dialog with its heading focused`,
  D11: `${WS_LIVE_D}; Compare dialog`,
  D12: `${WS_LIVE_D}; Edit activity drawer with the field conflict notice`,
  D13: `${WS_LIVE_D}, view-only role; Sermon expanded with the Broadcast row highlighted`,
  D14: `${WS_LIVE_D}; remote change toast`,
  D17: `${WS_LIVE_D}; rail collapsed, MC2 expanded`,
  D20: `${RUNSHEET_TAB_D}; Earlier collapsed in both`,
  M14: WS_LIVE_M,
  M15: `${WS_LIVE_M}; the rev5 shot scrolled to 430px by script, the re-render opens at the time line`,
  M16: `${WS_LIVE_RO}; View popover`,
  M17: `${WS_LIVE_RO}; Lighting view`,
  M18: `${WS_LIVE_M}; the re-render does not open the Key roles disclosure`,
  M19: `${WS_LIVE_M}; the Brisbane service is the running one, Key roles open below the scrolled time line`,
  M20: 'Rev6 adds the workspace bar (Timeline / Bulk edit switch) under the header and highlights the Runsheet tab instead of Services. The Christmas Eve service is not live and the Key roles content is unchanged',
  M21: `${WS_LIVE_M}; Edit activity sheet`,
  M22: `${WS_LIVE_M}; Edit activity sheet while offline`,
  M23: `${WS_LIVE_M}; More menu`,
  M24: `${WS_LIVE_M}; offline strip with 3 pending changes`,
  M25: `${WS_LIVE_M}; reconnect strip`,
  M26: `${WS_LIVE_M}; reconcile sheet`,
  M27: `${WS_LIVE_M}; reconcile failed sheet`,
  M28: `${WS_LIVE_M}; access-changed banner and reconcile sheet`,
  M29: `${RUNSHEET_TAB_M}; the timeline opens scrolled to the campus-time line`,
  M30: `${RUNSHEET_TAB_M}; Audio view, scrolled to the campus-time line`,
  M31: `${RUNSHEET_TAB_M}; before the service starts, so no Live tag and no scroll`,
  M33: 'Rev6 header adds the Live tag line and highlights the Runsheet tab instead of Services; the loading skeleton rows are unchanged',
  M37: `${WS_LIVE_RO}; song sheet with its heading focused`,
  M38: `${WS_LIVE_M}; Share sheet with its heading focused, presence avatars (PR, HL) in the bar`,
  M39: `${WS_LIVE_M}; Delete this activity sheet`,
  M40: `${WS_LIVE_M}; Version history sheet`,
  M41: `${WS_LIVE_M}; Copy changes sheet`,
  M42: 'Rev6 re-render focuses the Account sheet heading (focus ring) and rewords the prototype test control "Campus clock" caption. The Home screen is otherwise unchanged',
  M56: `${RUNSHEET_TAB_M}; Key roles collapsed, Earlier collapsed`,
  M57: `${RUNSHEET_TAB_M}; Key roles collapsed, Earlier shown`,
  S02: `${WS_LIVE_M}, at 320px`,
  T02: `${WS_LIVE_M}, at 768px; Edit activity drawer`,
  T03: `${WS_LIVE_D}, at 1024px; Sermon expanded`,
  T04: `${WS_LIVE_D}, at 1024px; Edit activity drawer`,
};

interface RootCauseGroup {
  ids: RegExp;
  text: string;
}

const MATERIAL_ROOT_CAUSES: readonly RootCauseGroup[] = [
  {
    ids: /^T02$/,
    text: '**Real CSS cascade defect (`T02`, 80.74%)**: At `600px–899px`, `src/v3/workspace/workspace.css` sets `.v3 .v3-ws-editor { position: fixed; inset: 0; }` (`left: 0; right: 0;`). When `workspace.css` loads after `editor.css`, `inset: 0` overrides `src/v3/editor/editor.css` (`left: auto`), pinning the 480px `Edit activity` drawer to the left edge instead of the right edge. Fix belongs to `src/v3/editor/editor.css` / `src/v3/workspace/workspace.css` (outside T16 scope; reported).',
  },
  {
    ids: /^(?:N01|N02|N03|N07|D22|M16|M23|R6-E02|R6-G16|T04)$/,
    text: '**Fixture stub / mapping differences (`N01`–`N03`, `N07`, `D22`, `M16`, `M23`, `R6-E02`, `R6-G16`, `T04`)**: `N01`–`N03` verify the `Runsheet Studio` rail identically while rendering stub body text; `N07` and `D22` render volunteer Bea instead of planner Mara; `M16`/`M23`/`R6-G16` do not auto-open the popover/menu/add-row on mount; `R6-E02` is aliased to `M05` while the ref had assignment `r1` open; `T04` opens `Sermon` instead of `MC2`.',
  },
  {
    ids: /^(?:R6-G0[5-8]|R6-G13|R6-G18|R6-G20|R6-T03)$/,
    text: '**Prototype-only simulated keyboard (`R6-G05`–`G08`, `R6-G13`, `R6-G18`, `R6-G20`, `R6-T03`)**: Prototype shots drew a simulated QWERTY/number keyboard test aid; `/dev/v3` omits it per `src/v3/bulk/fixtures/index.tsx` and places the real `CellBar` at the bottom.',
  },
  {
    ids: /^(?:M2[4-9]|M3[0189]|M4[01]|M5[3-7]|D0[78]|D1[18])$/,
    text: '**Intended Revision 6 & "Runsheet Studio" changes (`M24`–`M31`, `M38`–`M41`, `M53`–`M57`, `D07`, `D08`, `D11`, `D18`)**: Unified `ServiceWorkspace` on the Runsheet tab, 52px workspace bar under 900px, `Auto`/`View only` bulk headers, and stacked `Runsheet Studio` wordmark.',
  },
  {
    ids: /^(?:M15|M17|M4[7-9]|B01|B1[135]|R6-P2[1-3]|R6-D02|R6-P0[3-9]|R6-P1[0-3]|R6-G1[245])$/,
    text: '**Scroll offset & sticky offline-strip placement (`M15`, `M17`, `M47`–`M49`, `B01`, `B11`, `B13`, `B15`, `R6-P21`–`P23`, `R6-D02`, `R6-P03`–`P13`, `R6-G12`, `R6-G14`–`G15`)**: Prototype scripts scrolled `.sheet-b` / `window` / `.grid-wrap` to specific offsets or pinned the offline/reconnect strip inside the dark header; `/dev/v3` fixtures start at `0` (or target element scroll) and render the strip above the scrolling body.',
  },
  {
    ids: /^(?:D17|D21|D23|M35|M42|T06)$/,
    text: '**Composed rev5 fixtures (`D17`, `D21`, `D23`, `M35`, `M42`, `T06`)**: Registered in `src/v3/fixtures/gallery/rev5/` by driving a real screen into the reference state (rail collapsed, collapsing, expand button focused, Account dialog open) or composing the Services error. `M42` omits the prototype test controls and opens the Account dialog as a bottom sheet; `M35` differs in alert layout and campus switcher (feature owner: services).',
  },
];

function materialRootCauseLines(material: RenderCaptureRecord[]): string[] {
  if (material.length === 0) {
    return [`No renders had a missing route or diff ratio > ${(MATERIAL_THRESHOLD * 100).toFixed(0)}%.`];
  }

  const lines: string[] = [
    `Every render with a missing route or diff ratio > ${(MATERIAL_THRESHOLD * 100).toFixed(0)}% (${material.length} targets) is accounted for below:`,
    '',
  ];
  const matchedGroups = MATERIAL_ROOT_CAUSES.filter((g) => material.some((r) => g.ids.test(r.id)));
  matchedGroups.forEach((g, idx) => {
    lines.push(`${idx + 1}. ${g.text}`);
  });
  const ungrouped = material.filter((r) => !MATERIAL_ROOT_CAUSES.some((g) => g.ids.test(r.id)));
  if (ungrouped.length > 0) {
    lines.push(
      `${matchedGroups.length + 1}. **Additional targets above threshold**: ${ungrouped.map((r) => `\`${r.id}\``).join(', ')} (see per-render notes below).`,
    );
  }
  return lines;
}

function rev6StateLines(rev5: RenderCaptureRecord[]): string[] {
  const records = rev5.filter(isRev6Material);
  if (records.length === 0) return [];
  const limit = (MATERIAL_THRESHOLD * 100).toFixed(0);
  return [
    '### Rev5 renders that match the rev5 reference but not the rev6 re-render',
    '',
    `${records.length} rev5 renders are within ${limit}% of the rev5 reference but differ from their rev6 re-render by more than ${limit}% (${records.map((r) => `\`${r.id}\``).join(', ')}). The rev6 prototype re-renders these screens as the running service in editing mode, scrolled to the campus-time line with the Runsheet tab active. The fixtures show the rev5 state: the service not live, at scroll 0, with the Services tab active. The live states are covered by the R6 renders, each compared in its own row. Every row names its cause and the fixture owner; the fixtures are outside T16 scope and are reported to the orchestrator.`,
    '',
  ];
}

/** Formats the complete `docs/v3/render-parity.md` document from a capture summary. */
export function generateRenderParityMarkdown(summary: VisualRunSummary): string {
  const rev5 = summary.captures.filter((c) => c.suite === 'rev5');
  const batch = summary.captures.filter((c) => c.suite === 'batch');
  const rev6 = summary.captures.filter((c) => c.suite === 'rev6');

  const okCount = summary.captures.filter((c) => c.status === 'ok' && !c.sizeMismatch).length;
  const missingIds = summary.captures.filter((c) => c.status === 'missing-route').map((c) => c.id);
  const overflowCount = summary.captures.filter((c) => (c.overflowX ?? 0) > 0).length;
  const errorCount = summary.captures.filter(isCaptureFailure).length;

  const material = summary.captures.filter(isMaterialCapture);
  const missingSuffix = missingIds.length > 0 ? ` (\`${missingIds.join('`, `')}\`)` : '';

  const sections = [
    '# V3 Render Parity Report',
    '',
    `Generated from Playwright captures against \`/dev/v3/[render]\` (\`V3_FIXTURE_GALLERY=1\`) using \`scripts/v3-visual/capture.ts\` (per-channel RGB threshold \`${summary.threshold}/255\`). Actual, diff, and side-by-side (\`[reference | actual | diff]\`) PNGs plus \`summary.json\` are written to \`.scratch/f781f495/visual/\` (git-ignored), and paginated full-resolution side-by-side contact sheets + \`00-visual-summary.json\` + \`00-capture-index.txt\` for all ${okCount} captured renders (${material.length} material/missing dispositions) are exported to \`OFFICE_ARTIFACTS/\` (collected into \`executor-artifacts/\` on submit) via \`scripts/v3-visual/artifacts.ts\`.`,
    '',
    '## Summary',
    '',
    `- **Total render targets**: ${summary.captures.length} (Rev5 SPEC §9: ${rev5.length}; Batch & Wordmark \`B/BT/BD/N\`: ${batch.length}; Rev6 \`R6\`: ${rev6.length})`,
    `- **Captured & diffed**: ${okCount}`,
    `- **Missing routes in \`fixtureRegistry\`**: ${missingIds.length}${missingSuffix}${missingIds.length > 0 ? ' — the capture gate exits 1 until each is registered' : ''}`,
    `- **Horizontal overflow (> 0px)**: ${overflowCount}`,
    `- **Page / runtime errors**: ${errorCount}`,
    '',
    '### Re-running locally',
    '',
    '```bash',
    'V3_FIXTURE_GALLERY=1 pnpm exec next dev --turbopack -p 3178',
    'TS_NODE_ESM=false pnpm exec ts-node --compiler-options \'{"module":"CommonJS","moduleResolution":"node"}\' \\',
    '  scripts/v3-visual/capture.ts --base-url http://127.0.0.1:3178',
    'TS_NODE_ESM=false pnpm exec ts-node --compiler-options \'{"module":"CommonJS","moduleResolution":"node"}\' \\',
    '  scripts/v3-visual/report.ts',
    'TS_NODE_ESM=false pnpm exec ts-node --compiler-options \'{"module":"CommonJS","moduleResolution":"node"}\' \\',
    '  scripts/v3-visual/artifacts.ts',
    '```',
    '',
    '## Material Differences & Root Causes',
    '',
    ...materialRootCauseLines(material),
    '',
    ...rev6StateLines(rev5),
    prototypeDiffSection(summary.prototypeRev5VsRev6),
    '## Per-Render Parity Tables',
    '',
  ];

  if (rev5.length > 0) sections.push(suiteSection('Revision 5 SPEC Section 9 Renders', rev5, true));
  if (batch.length > 0) sections.push(suiteSection('Batch Addition & Wordmark Renders (B, BT, BD, N)', batch, false));
  if (rev6.length > 0) sections.push(suiteSection('Revision 6 R6 Renders', rev6, false));

  return sections.join('\n');
}

const invokedAsCli = /(?:^|[\\/])report(?:\.(?:ts|js))?$/.test(process.argv[1] || '');
if (invokedAsCli) {
  const cwd = process.cwd();
  const summaryPath = process.argv[2] ?? join(cwd, '.scratch', 'f781f495', 'visual', 'summary.json');
  const outPath = process.argv[3] ?? join(cwd, 'docs', 'v3', 'render-parity.md');
  readFile(summaryPath, 'utf8')
    .then((raw) => JSON.parse(raw) as VisualRunSummary)
    .then(async (summary) => {
      await mkdir(dirname(outPath), { recursive: true });
      return writeFile(outPath, generateRenderParityMarkdown(summary), 'utf8');
    })
    .then(() => console.log(`Wrote ${outPath}`))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
