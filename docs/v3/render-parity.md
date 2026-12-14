# V3 Render Parity Report

Generated from Playwright captures against `/dev/v3/[render]` (`V3_FIXTURE_GALLERY=1`) using `scripts/v3-visual/capture.ts` (per-channel RGB threshold `16/255`). Actual, diff, and side-by-side (`[reference | actual | diff]`) PNGs plus `summary.json` are written to `.scratch/f781f495/visual/` (git-ignored), and paginated full-resolution side-by-side contact sheets + `00-visual-summary.json` + `00-capture-index.txt` for all 192 captured renders (96 material/missing dispositions) are exported to `OFFICE_ARTIFACTS/` (collected into `executor-artifacts/` on submit) via `scripts/v3-visual/artifacts.ts`.

## Summary

- **Total render targets**: 192 (Rev5 SPEC §9: 88; Batch & Wordmark `B/BT/BD/N`: 28; Rev6 `R6`: 76)
- **Captured & diffed**: 192
- **Missing routes in `fixtureRegistry`**: 0
- **Horizontal overflow (> 0px)**: 0
- **Page / runtime errors**: 0

### Re-running locally

```bash
V3_FIXTURE_GALLERY=1 pnpm exec next dev --turbopack -p 3178
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-visual/capture.ts --base-url http://127.0.0.1:3178
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-visual/report.ts
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-visual/artifacts.ts
```

## Material Differences & Root Causes

Every render with a missing route or diff ratio > 15% (96 targets) is accounted for below:

1. **Real CSS cascade defect (`T02`, 80.74%)**: At `600px–899px`, `src/v3/workspace/workspace.css` sets `.v3 .v3-ws-editor { position: fixed; inset: 0; }` (`left: 0; right: 0;`). When `workspace.css` loads after `editor.css`, `inset: 0` overrides `src/v3/editor/editor.css` (`left: auto`), pinning the 480px `Edit activity` drawer to the left edge instead of the right edge. Fix belongs to `src/v3/editor/editor.css` / `src/v3/workspace/workspace.css` (outside T16 scope; reported).
2. **Fixture stub / mapping differences (`N01`–`N03`, `N07`, `D22`, `M16`, `M23`, `R6-E02`, `R6-G16`, `T04`)**: `N01`–`N03` verify the `Runsheet Studio` rail identically while rendering stub body text; `N07` and `D22` render volunteer Bea instead of planner Mara; `M16`/`M23`/`R6-G16` do not auto-open the popover/menu/add-row on mount; `R6-E02` is aliased to `M05` while the ref had assignment `r1` open; `T04` opens `Sermon` instead of `MC2`.
3. **Prototype-only simulated keyboard (`R6-G05`–`G08`, `R6-G13`, `R6-G18`, `R6-G20`, `R6-T03`)**: Prototype shots drew a simulated QWERTY/number keyboard test aid; `/dev/v3` omits it per `src/v3/bulk/fixtures/index.tsx` and places the real `CellBar` at the bottom.
4. **Intended Revision 6 & "Runsheet Studio" changes (`M24`–`M31`, `M38`–`M41`, `M53`–`M57`, `D07`, `D08`, `D11`, `D18`)**: Unified `ServiceWorkspace` on the Runsheet tab, 52px workspace bar under 900px, `Auto`/`View only` bulk headers, and stacked `Runsheet Studio` wordmark.
5. **Scroll offset & sticky offline-strip placement (`M15`, `M17`, `M47`–`M49`, `B01`, `B11`, `B13`, `B15`, `R6-P21`–`P23`, `R6-D02`, `R6-P03`–`P13`, `R6-G12`, `R6-G14`–`G15`)**: Prototype scripts scrolled `.sheet-b` / `window` / `.grid-wrap` to specific offsets or pinned the offline/reconnect strip inside the dark header; `/dev/v3` fixtures start at `0` (or target element scroll) and render the strip above the scrolling body.
6. **Composed rev5 fixtures (`D17`, `D21`, `D23`, `M35`, `M42`, `T06`)**: Registered in `src/v3/fixtures/gallery/rev5/` by driving a real screen into the reference state (rail collapsed, collapsing, expand button focused, Account dialog open) or composing the Services error. `M42` omits the prototype test controls and opens the Account dialog as a bottom sheet; `M35` differs in alert layout and campus switcher (feature owner: services).
7. **Additional targets above threshold**: `D02`, `M02`, `M12`, `M19`, `M20`, `M21`, `M22`, `M50`, `M51`, `B02`, `B03`, `B04`, `B05`, `B06`, `B12`, `R6-D03`, `R6-D04`, `R6-D08`, `R6-D12`, `R6-E01`, `R6-E03`, `R6-G04`, `R6-G10`, `R6-G11`, `R6-P16`, `R6-P17`, `R6-P24`, `R6-P27`, `R6-S01`, `R6-S02`, `R6-T04` (see per-render notes below).

### Rev5 renders that match the rev5 reference but not the rev6 re-render

15 rev5 renders are within 15% of the rev5 reference but differ from their rev6 re-render by more than 15% (`D05`, `D06`, `D09`, `D10`, `D12`, `D13`, `D14`, `D17`, `M14`, `M18`, `M28`, `M37`, `M39`, `S02`, `T03`). The rev6 prototype re-renders these screens as the running service in editing mode, scrolled to the campus-time line with the Runsheet tab active. The fixtures show the rev5 state: the service not live, at scroll 0, with the Services tab active. The live states are covered by the R6 renders, each compared in its own row. Every row names its cause and the fixture owner; the fixtures are outside T16 scope and are reported to the orchestrator.

## Prototype Revision 5 vs Revision 6 Re-renders

Compared all 88 revision 5 reference PNGs (`runsheet-v3-design/prototype/renders`) against the non-`R6` re-renders in `runsheet-v3-rev6-design/prototype/renders` (generated by `shot-rev5-screens.mjs`).

- **Unchanged (≤ 0.50% pixel diff)**: 35 screens (`D01`, `D02`, `D03`, `D04`, `D15`, `D18`, `D19`, `D21`, `D22`, `D23`, `M01`, `M02`, `M03`, `M04`, `M05`, `M08`, `M09`, `M10`, `M11`, `M12`, `M13`, `M32`, `M34`, `M35`, `M36`, `M43`, `M44`, `M45`, `M47`, `M50`, `M51`, `S01`, `T01`, `T05`, `T06`) — Home, Roster, Services, Sign-in, and Templates remain unchanged per `CHANGES-vs-rev5.md` (with `D01`–`D23` / `M43`–`M45` in the Rev6 prototype still showing the Rev5 wordmark/copy prior to the Batch addition's section 13 "Runsheet Studio" update).
- **Missing in Rev6 re-renders**: 1 (`D16`; `D16` was not in `shot-rev5-screens.mjs`).
- **Changed (> 0.50% pixel diff)**: 52 screens — every change corresponds to `CHANGES-vs-rev5.md` (unified `ServiceWorkspace` replacing `Live()`, 52px workspace bar under 900px, read-first live opening at campus time line, `Runsheet` tab highlighted for services while templates keep `Services`, bulk edit `Auto` / `View only` headers and `View` button, and `manage.js` batch options on `M46`–`M52`).

| Render ID | Diff vs Rev5 | Cause |
| --- | ---: | --- |
| D05 | 48.69% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; MC2 expanded with Edit / Add below |
| D06 | 28.78% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Edit activity drawer open over the re-scrolled timeline |
| D07 | 20.34% | Rev6 bulk edit (`Auto`/`View only`, `View` button, `>` scroll) |
| D08 | 21.56% | Rev6 bulk edit (`Auto`/`View only`, `View` button, `>` scroll) |
| D09 | 39.17% | Rev6 workspace header (service picker, Updated chip, Share) replaces the rev5 Runsheet page title and time picker button, and Key roles moves to a right column; the timeline opens at the campus-time line with Earlier folded away |
| D10 | 6.79% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Version history dialog with its heading focused |
| D11 | 6.42% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Compare dialog |
| D12 | 29.12% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Edit activity drawer with the field conflict notice |
| D13 | 33.64% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line, view-only role; Sermon expanded with the Broadcast row highlighted |
| D14 | 23.38% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; remote change toast |
| D17 | 47.63% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; rail collapsed, MC2 expanded |
| D20 | 15.46% | Rev6 workspace header (service picker, Updated chip, Share) replaces the rev5 Runsheet page title and time picker button, and Key roles moves to a right column; Earlier collapsed in both |
| M06 | 0.95% | Focus ring emulation on sheet heading (`Emulation.setFocusEmulationEnabled`) |
| M07 | 0.97% | Focus ring emulation on sheet heading (`Emulation.setFocusEmulationEnabled`) |
| M14 | 31.90% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line |
| M15 | 81.50% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; the rev5 shot scrolled to 430px by script, the re-render opens at the time line |
| M16 | 29.43% | Rev6 header with a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; View popover |
| M17 | 81.20% | Rev6 header with a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Lighting view |
| M18 | 79.20% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; the re-render does not open the Key roles disclosure |
| M19 | 55.91% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; the Brisbane service is the running one, Key roles open below the scrolled time line |
| M20 | 34.20% | Rev6 adds the workspace bar (Timeline / Bulk edit switch) under the header and highlights the Runsheet tab instead of Services. The Christmas Eve service is not live and the Key roles content is unchanged |
| M21 | 1.57% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Edit activity sheet |
| M22 | 1.41% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Edit activity sheet while offline |
| M23 | 19.46% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; More menu |
| M24 | 61.03% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; offline strip with 3 pending changes |
| M25 | 42.10% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; reconnect strip |
| M26 | 1.87% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; reconcile sheet |
| M27 | 1.48% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; reconcile failed sheet |
| M28 | 16.07% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; access-changed banner and reconcile sheet |
| M29 | 26.01% | Rev6 workspace header (service picker, Updated chip) replaces the rev5 Runsheet page title, time picker button and avatar; the timeline opens scrolled to the campus-time line |
| M30 | 26.07% | Rev6 workspace header (service picker, Updated chip) replaces the rev5 Runsheet page title, time picker button and avatar; Audio view, scrolled to the campus-time line |
| M31 | 22.27% | Rev6 workspace header (service picker, Updated chip) replaces the rev5 Runsheet page title, time picker button and avatar; before the service starts, so no Live tag and no scroll |
| M33 | 1.16% | Rev6 header adds the Live tag line and highlights the Runsheet tab instead of Services; the loading skeleton rows are unchanged |
| M37 | 10.78% | Rev6 header with a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; song sheet with its heading focused |
| M38 | 16.81% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Share sheet with its heading focused, presence avatars (PR, HL) in the bar |
| M39 | 17.13% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Delete this activity sheet |
| M40 | 9.50% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Version history sheet |
| M41 | 11.09% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line; Copy changes sheet |
| M42 | 1.13% | Rev6 re-render focuses the Account sheet heading (focus ring) and rewords the prototype test control "Campus clock" caption. The Home screen is otherwise unchanged |
| M46 | 0.97% | Batch-create options carried into `manage.js` (`CHANGES-vs-rev5.md`) |
| M48 | 0.53% | Batch-create options carried into `manage.js` (`CHANGES-vs-rev5.md`) |
| M49 | 0.73% | Batch-create options carried into `manage.js` (`CHANGES-vs-rev5.md`) |
| M52 | 0.83% | Batch-create options carried into `manage.js` (`CHANGES-vs-rev5.md`) |
| M53 | 16.95% | Template workspace bar/header (`CHANGES-vs-rev5.md`) |
| M54 | 13.82% | Template workspace bar/header (`CHANGES-vs-rev5.md`) |
| M55 | 16.01% | Template workspace bar/header (`CHANGES-vs-rev5.md`) |
| M56 | 33.89% | Rev6 workspace header (service picker, Updated chip) replaces the rev5 Runsheet page title, time picker button and avatar; Key roles collapsed, Earlier collapsed |
| M57 | 79.41% | Rev6 workspace header (service picker, Updated chip) replaces the rev5 Runsheet page title, time picker button and avatar; Key roles collapsed, Earlier shown |
| S02 | 75.12% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line, at 320px |
| T02 | 9.36% | Rev6 workspace bar (Timeline / Bulk edit switch, Finish editing) under a Live tag line, Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line, at 768px; Edit activity drawer |
| T03 | 26.64% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line, at 1024px; Sermon expanded |
| T04 | 7.58% | Rev6 unified workspace header (Live tag, Timeline / Bulk edit switch, Finish editing, Share), Runsheet tab highlighted instead of Services, and the running service opened read-first at the campus-time line, at 1024px; Edit activity drawer |

## Per-Render Parity Tables

### Revision 5 SPEC Section 9 Renders (88 renders)

| Render ID | Route | Viewport | Diff vs Rev5 | Diff vs Rev6 | Notes |
| --- | --- | --- | ---: | ---: | --- |
| D01 | `/dev/v3/D01` | 1440x900@1x | 9.25% | 9.25% | Parity within minor font/antialiasing/spacing tolerance. |
| D02 | `/dev/v3/D02` | 1440x900@1x | 15.98% | 15.98% | Volunteer Home: the Needs your response and Today rows are about 14px shorter in the fixture than in the reference, so the rows below sit up to about 35px higher. Copy and structure match. Owner: src/v3/home/fixtures. |
| D03 | `/dev/v3/D03` | 1440x900@1x | 12.61% | 12.61% | Parity within minor font/antialiasing/spacing tolerance. |
| D04 | `/dev/v3/D04` | 1440x900@1x | 9.76% | 9.76% | Parity within minor font/antialiasing/spacing tolerance. |
| D05 | `/dev/v3/D05` | 1440x900@1x | 11.17% | 50.51% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, and MC2 expanded with Edit / Add below in the re-render. Live state: R6-D02. Owner: src/v3/workspace/fixtures. |
| D06 | `/dev/v3/D06` | 1440x900@1x | 9.67% | 31.22% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, with the Edit activity drawer open in both. Live state: R6-D03. Owner: src/v3/editor/fixtures. |
| D07 | `/dev/v3/D07` | 1440x900@1x | 27.84% | 26.81% | Intended rev6 bulk edit changes (Auto / View only column sublabels, View button, > scroll button) + Runsheet Studio wordmark. |
| D08 | `/dev/v3/D08` | 1440x900@1x | 29.66% | 28.75% | Intended rev6 bulk edit changes + Runsheet Studio wordmark. |
| D09 | `/dev/v3/D09` | 1440x900@1x | 13.81% | 38.14% | Same unified workspace header and Runsheet tab in both. Rev6 re-render is scrolled to the campus-time line with Earlier folded away; the fixture is at scroll 0 with Earlier expanded. Live state: R6-D01. Owner: src/v3/runsheet-tab/fixtures. |
| D10 | `/dev/v3/D10` | 1440x900@1x | 13.66% | 15.53% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, with the Version history dialog open in both (the re-render also focuses the dialog heading, the fixture the Close button). Live state: R6-P24. Owner: src/v3/history/fixtures. |
| D11 | `/dev/v3/D11` | 1440x900@1x | 15.00% | 16.29% | Runsheet Studio wordmark + dialog sizing/spacing. |
| D12 | `/dev/v3/D12` | 1440x900@1x | 10.12% | 31.50% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, with the Edit activity drawer and Paolo's conflict notice open in both. No R6 render shows the conflict. Owner: src/v3/editor/fixtures. |
| D13 | `/dev/v3/D13` | 1440x900@1x | 10.64% | 39.43% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, and the re-render opens Sermon with the Broadcast row highlighted. Live state: R6-D08. Owner: src/v3/workspace/fixtures. |
| D14 | `/dev/v3/D14` | 1440x900@1x | 10.07% | 24.23% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, with the "Paolo Reyes changed MC2" toast in both. No R6 render shows the remote change. Owner: src/v3/awareness/fixtures. |
| D15 | `/dev/v3/D15` | 1440x900@1x | 0.31% | 0.31% | Parity within minor font/antialiasing/spacing tolerance. |
| D16 | `/dev/v3/D16` | 1440x900@1x | 11.28% | — | Parity within minor font/antialiasing/spacing tolerance. |
| D17 | `/dev/v3/D17` | 1440x900@1x | 10.92% | 49.25% | Composed fixture: workspace with the rail collapsed. Differences are the rev6 workspace header and Runsheet Studio wordmark. |
| D18 | `/dev/v3/D18` | 1440x900@1x | 19.92% | 19.92% | Runsheet Studio wordmark + Services tab highlight + sheet scroll position. |
| D19 | `/dev/v3/D19` | 1440x900@1x | 11.25% | 11.25% | Parity within minor font/antialiasing/spacing tolerance. |
| D20 | `/dev/v3/D20` | 1440x900@1x | 14.40% | 12.18% | Parity within minor font/antialiasing/spacing tolerance. |
| D21 | `/dev/v3/D21` | 1440x900@1x | 10.62% | 10.62% | Composed fixture: Home with the rail collapsing, frozen halfway through the 240ms transition. |
| D22 | `/dev/v3/D22` | 1440x900@1x | 29.47% | 29.47% | Collapsed rail matches; rev5 ref D22 shows planner Mara while fixture D22 shows volunteer Bea. |
| D23 | `/dev/v3/D23` | 1440x900@1x | 9.00% | 9.00% | Composed fixture: Home with the rail collapsed and the expand button focused over the folded logo. |
| M01 | `/dev/v3/M01` | 390x844@2x | 12.05% | 12.18% | Parity within minor font/antialiasing/spacing tolerance. |
| M02 | `/dev/v3/M02` | 390x844@2x | 18.65% | 18.65% | Slightly taller assignment row padding + Runsheet icon spacing shifts lower cards down ~12px. |
| M03 | `/dev/v3/M03` | 390x844@2x | 13.29% | 13.29% | Parity within minor font/antialiasing/spacing tolerance. |
| M04 | `/dev/v3/M04` | 390x844@2x | 6.41% | 6.41% | Parity within minor font/antialiasing/spacing tolerance. |
| M05 | `/dev/v3/M05` | 390x844@2x | 8.85% | 9.08% | Parity within minor font/antialiasing/spacing tolerance. |
| M06 | `/dev/v3/M06` | 390x844@2x | 7.75% | 8.26% | Parity within minor font/antialiasing/spacing tolerance. |
| M07 | `/dev/v3/M07` | 390x844@2x | 10.55% | 10.17% | Parity within minor font/antialiasing/spacing tolerance. |
| M08 | `/dev/v3/M08` | 390x844@2x | 7.00% | 7.00% | Parity within minor font/antialiasing/spacing tolerance. |
| M09 | `/dev/v3/M09` | 390x844@2x | 9.02% | 9.02% | Parity within minor font/antialiasing/spacing tolerance. |
| M10 | `/dev/v3/M10` | 390x844@2x | 11.16% | 11.28% | Parity within minor font/antialiasing/spacing tolerance. |
| M11 | `/dev/v3/M11` | 390x844@2x | 6.01% | 6.01% | Parity within minor font/antialiasing/spacing tolerance. |
| M12 | `/dev/v3/M12` | 390x844@2x | 16.31% | 16.54% | Slight vertical spacing shift in Services list rows. |
| M13 | `/dev/v3/M13` | 390x844@2x | 13.58% | 13.63% | Parity within minor font/antialiasing/spacing tolerance. |
| M14 | `/dev/v3/M14` | 390x844@2x | 10.73% | 32.04% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, and the re-render shows the Timeline / Bulk edit switch and Finish editing in a second header row. Live state: R6-P04. Owner: src/v3/workspace/fixtures. |
| M15 | `/dev/v3/M15` | 390x844@2x | 17.50% | 77.65% | Fixture starts at top of timeline (ref scrolled to 430px to center expanded activity). |
| M16 | `/dev/v3/M16` | 390x844@2x | 31.98% | 52.83% | Fixture M16 does not open the View popover on initial render; underlying workspace matches. |
| M17 | `/dev/v3/M17` | 390x844@2x | 21.46% | 78.20% | Fixture starts at top of timeline (ref scrolled to 300px to center Fast Songs). |
| M18 | `/dev/v3/M18` | 390x844@2x | 13.51% | 77.23% | Rev6 re-render does not open the Key roles disclosure: it shows the live timeline in editing mode scrolled to the campus-time line, while the fixture shows Key roles open, not live, with the Services tab active. Roles in editing: R6-P25. Owner: src/v3/workspace/fixtures. |
| M19 | `/dev/v3/M19` | 390x844@2x | 15.46% | 53.92% | Key roles row height/spacing slightly taller (~4px/row). |
| M20 | `/dev/v3/M20` | 390x844@2x | 23.77% | 39.15% | Key roles row height/spacing slightly taller (~4px/row) below unavailable banner. |
| M21 | `/dev/v3/M21` | 390x844@2x | 15.40% | 16.47% | Slight font/spacing variance inside mobile activity editor. |
| M22 | `/dev/v3/M22` | 390x844@2x | 18.38% | 19.00% | Slight font/spacing variance inside offline mobile activity editor. |
| M23 | `/dev/v3/M23` | 390x844@2x | 35.19% | 44.40% | Fixture M23 does not open the More menu on initial render; underlying workspace matches. |
| M24 | `/dev/v3/M24` | 390x844@2x | 31.42% | 50.77% | Intended rev6 workspace bar under 900 + fixture starts at top (ref scrolled to 700px). |
| M25 | `/dev/v3/M25` | 390x844@2x | 32.68% | 32.80% | Intended rev6 workspace bar under 900 shifts reconnect strip and timeline down 52px. |
| M26 | `/dev/v3/M26` | 390x844@2x | 23.93% | 23.11% | Reconcile sheet height/spacing + rev6 workspace bar behind scrim. |
| M27 | `/dev/v3/M27` | 390x844@2x | 18.62% | 17.72% | Reconcile failed sheet height/spacing + rev6 workspace bar behind scrim. |
| M28 | `/dev/v3/M28` | 390x844@2x | 11.12% | 21.79% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, with the access-changed banner and Offline changes not sent sheet in both. No R6 render shows the sheet. Owner: src/v3/offline/fixtures. |
| M29 | `/dev/v3/M29` | 390x844@2x | 47.65% | 38.11% | Intended rev6 change: Runsheet tab renders unified ServiceWorkspace (Live header + workspace bar) replacing legacy Live screen. |
| M30 | `/dev/v3/M30` | 390x844@2x | 54.63% | 44.85% | Intended rev6 change: Runsheet tab renders unified ServiceWorkspace + View: Audio. |
| M31 | `/dev/v3/M31` | 390x844@2x | 23.24% | 10.58% | Intended rev6 change: Runsheet tab renders unified ServiceWorkspace (before service start). |
| M32 | `/dev/v3/M32` | 390x844@2x | 3.37% | 3.37% | Parity within minor font/antialiasing/spacing tolerance. |
| M33 | `/dev/v3/M33` | 390x844@2x | 3.26% | 3.45% | Parity within minor font/antialiasing/spacing tolerance. |
| M34 | `/dev/v3/M34` | 390x844@2x | 2.23% | 2.33% | Parity within minor font/antialiasing/spacing tolerance. |
| M35 | `/dev/v3/M35` | 390x844@2x | 15.82% | 15.82% | Composed fixture: Services load error. Differences are the production alert icon, Try again placed under the alert, and the campus switcher. |
| M36 | `/dev/v3/M36` | 390x844@2x | 8.36% | 8.47% | Parity within minor font/antialiasing/spacing tolerance. |
| M37 | `/dev/v3/M37` | 390x844@2x | 14.14% | 16.70% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, with the Steadfast song sheet open in both (the re-render focuses the sheet heading, the fixture the Close button). No R6 render shows the song sheet. Owner: src/v3/actions/fixtures. |
| M38 | `/dev/v3/M38` | 390x844@2x | 17.23% | 25.10% | Share sheet height/spacing + rev6 workspace bar behind scrim. |
| M39 | `/dev/v3/M39` | 390x844@2x | 11.01% | 22.16% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, with the Delete this activity sheet open in both (the re-render focuses the sheet heading, the fixture the Cancel button). No R6 render shows the sheet. Owner: src/v3/workspace/fixtures. |
| M40 | `/dev/v3/M40` | 390x844@2x | 18.02% | 26.11% | Version history sheet height/spacing + rev6 workspace bar behind scrim. |
| M41 | `/dev/v3/M41` | 390x844@2x | 15.28% | 22.80% | Copy changes sheet height/spacing + rev6 workspace bar behind scrim. |
| M42 | `/dev/v3/M42` | 390x844@2x | 69.70% | 69.67% | Composed fixture: Account dialog opened from the header avatar. The prototype test controls ("Not part of the design") are not rebuilt, and the dialog opens as a bottom sheet over the Home screen. |
| M43 | `/dev/v3/M43` | 390x844@2x | 1.80% | 1.80% | Parity within minor font/antialiasing/spacing tolerance. |
| M44 | `/dev/v3/M44` | 390x844@2x | 3.34% | 3.34% | Parity within minor font/antialiasing/spacing tolerance. |
| M45 | `/dev/v3/M45` | 390x844@2x | 5.11% | 5.11% | Parity within minor font/antialiasing/spacing tolerance. |
| M46 | `/dev/v3/M46` | 390x844@2x | 13.02% | 13.99% | Parity within minor font/antialiasing/spacing tolerance. |
| M47 | `/dev/v3/M47` | 390x844@2x | 41.52% | 41.53% | Fixture sheet starts at scrollTop=0 (ref scrolled sheet body to 230px). |
| M48 | `/dev/v3/M48` | 390x844@2x | 36.80% | 37.13% | Fixture sheet starts at scrollTop=0 (ref scrolled sheet body to 420px). |
| M49 | `/dev/v3/M49` | 390x844@2x | 36.87% | 37.60% | Fixture sheet starts at scrollTop=0 (ref scrolled to show error banner at bottom). |
| M50 | `/dev/v3/M50` | 390x844@2x | 24.75% | 24.75% | Sheet height/spacing variance on New service without schedule permission. |
| M51 | `/dev/v3/M51` | 390x844@2x | 21.16% | 21.16% | Services list scroll offset differs from ref. |
| M52 | `/dev/v3/M52` | 390x844@2x | 12.34% | 13.16% | Parity within minor font/antialiasing/spacing tolerance. |
| M53 | `/dev/v3/M53` | 390x844@2x | 23.60% | 24.41% | Intended rev6 workspace bar on template + More menu open state/scroll. |
| M54 | `/dev/v3/M54` | 390x844@2x | 15.56% | 17.94% | Template settings sheet height/spacing + rev6 workspace bar behind scrim. |
| M55 | `/dev/v3/M55` | 390x844@2x | 21.13% | 23.00% | Template delete sheet height/spacing + rev6 workspace bar behind scrim. |
| M56 | `/dev/v3/M56` | 390x844@2x | 39.76% | 23.72% | Intended rev6 change: Runsheet tab unified ServiceWorkspace with Earlier collapsed. |
| M57 | `/dev/v3/M57` | 390x844@2x | 24.28% | 71.51% | Intended rev6 change: Runsheet tab unified ServiceWorkspace with Earlier shown (ref scrolled to top). |
| S01 | `/dev/v3/S01` | 320x640@2x | 10.61% | 10.68% | Parity within minor font/antialiasing/spacing tolerance. |
| S02 | `/dev/v3/S02` | 320x640@2x | 11.58% | 72.55% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, at 320px. Live state: R6-S02. Owner: src/v3/workspace/fixtures. |
| T01 | `/dev/v3/T01` | 768x1024@1x | 8.84% | 8.84% | Parity within minor font/antialiasing/spacing tolerance. |
| T02 | `/dev/v3/T02` | 768x1024@1x | 80.74% | 81.07% | Real CSS bug (workspace/editor): at 600-899px, workspace.css `.v3-ws-editor { inset: 0 }` overrides editor.css `left: auto`, pinning the 480px Edit activity drawer to the left edge instead of right; also opens Sermon instead of MC2. |
| T03 | `/dev/v3/T03` | 1024x768@1x | 9.56% | 26.71% | Rev6 re-render opens the running service in editing mode (Live badge, Finish editing, Runsheet tab active) scrolled to the campus-time line; the fixture shows the same service not live, at scroll 0, with the Services tab active, at 1024px, and the re-render opens Sermon expanded. Live state: R6-T04. Owner: src/v3/workspace/fixtures. |
| T04 | `/dev/v3/T04` | 1024x768@1x | 47.30% | 48.99% | Fixture opens Sermon (duration 47 saving) instead of MC2; Runsheet Studio wordmark + scrim over rail differ from rev5. |
| T05 | `/dev/v3/T05` | 1024x768@1x | 8.16% | 8.16% | Parity within minor font/antialiasing/spacing tolerance. |
| T06 | `/dev/v3/T06` | 1024x768@1x | 10.18% | 10.18% | Composed fixture: Roster at 1024 with the rail collapsed. |

### Batch Addition & Wordmark Renders (B, BT, BD, N) (28 renders)

| Render ID | Route | Viewport | Diff Ratio | Notes |
| --- | --- | --- | ---: | --- |
| B01 | `/dev/v3/B01` | 390x844@2x | 22.57% | Fixture scrolled to field 3 (Date visible); batch ref scrolled to bottom of sheet. |
| B02 | `/dev/v3/B02` | 390x844@2x | 15.07% | Minor sheet scroll/field height variance (~8px vertical shift). |
| B03 | `/dev/v3/B03` | 390x844@2x | 15.52% | Minor sheet scroll/field height variance (~8px vertical shift). |
| B04 | `/dev/v3/B04` | 390x844@2x | 15.05% | Minor sheet scroll/field height variance (~8px vertical shift). |
| B05 | `/dev/v3/B05` | 390x844@2x | 15.71% | Minor sheet scroll/field height variance (~8px vertical shift). |
| B06 | `/dev/v3/B06` | 390x844@2x | 15.83% | Minor sheet scroll/field height variance (~8px vertical shift). |
| B07 | `/dev/v3/B07` | 390x844@2x | 9.36% | Parity within minor font/antialiasing/spacing tolerance. |
| B08 | `/dev/v3/B08` | 390x844@2x | 9.56% | Parity within minor font/antialiasing/spacing tolerance. |
| B09 | `/dev/v3/B09` | 390x844@2x | 9.44% | Parity within minor font/antialiasing/spacing tolerance. |
| B10 | `/dev/v3/B10` | 390x844@2x | 11.08% | Parity within minor font/antialiasing/spacing tolerance. |
| B11 | `/dev/v3/B11` | 390x844@2x | 23.06% | Fixture sheet starts at scrollTop=0 and Services offline banner not rendered behind sheet. |
| B12 | `/dev/v3/B12` | 390x844@2x | 15.43% | Minor sheet scroll/field height variance (~8px vertical shift). |
| B13 | `/dev/v3/B13` | 390x844@2x | 20.80% | Services list scroll offset differs slightly from batch ref. |
| B14 | `/dev/v3/B14` | 320x640@2x | 14.53% | Parity within minor font/antialiasing/spacing tolerance. |
| B15 | `/dev/v3/B15` | 390x844@2x | 25.04% | Fixture scrolled `.v3-bt` offset 4 (ref scrolled `bm-one` into view -40px). |
| BD01 | `/dev/v3/BD01` | 1440x900@1x | 8.64% | Parity within minor font/antialiasing/spacing tolerance. |
| BD02 | `/dev/v3/BD02` | 1440x900@1x | 8.77% | Parity within minor font/antialiasing/spacing tolerance. |
| BD03 | `/dev/v3/BD03` | 1440x900@1x | 6.51% | Parity within minor font/antialiasing/spacing tolerance. |
| BD04 | `/dev/v3/BD04` | 1440x900@1x | 7.59% | Parity within minor font/antialiasing/spacing tolerance. |
| BD05 | `/dev/v3/BD05` | 1440x900@1x | 6.22% | Parity within minor font/antialiasing/spacing tolerance. |
| BT01 | `/dev/v3/BT01` | 768x1024@1x | 12.87% | Parity within minor font/antialiasing/spacing tolerance. |
| N01 | `/dev/v3/N01` | 1440x900@1x | 41.35% | Rail matches pixel-for-pixel; fixture N01 renders stub body text ("Fixture page body") instead of full Home cards. |
| N02 | `/dev/v3/N02` | 1024x768@1x | 43.88% | Rail matches pixel-for-pixel; fixture N02 renders stub body text instead of full Roster calendar. |
| N03 | `/dev/v3/N03` | 1440x900@1x | 41.26% | Collapsed rail matches pixel-for-pixel; fixture N03 renders stub body text instead of full Home cards. |
| N04 | `/dev/v3/N04` | 390x844@2x | 4.38% | Parity within minor font/antialiasing/spacing tolerance. |
| N05 | `/dev/v3/N05` | 1440x900@1x | 0.31% | Parity within minor font/antialiasing/spacing tolerance. |
| N06 | `/dev/v3/N06` | 1440x900@1x | 0.75% | Parity within minor font/antialiasing/spacing tolerance. |
| N07 | `/dev/v3/N07` | 390x844@2x | 28.67% | Batch ref N07 shows planner Mara ("Services you plan"); fixture N07 aliases M01 (volunteer Bea). |

### Revision 6 R6 Renders (76 renders)

| Render ID | Route | Viewport | Diff Ratio | Notes |
| --- | --- | --- | ---: | --- |
| R6-D01 | `/dev/v3/R6-D01` | 1440x900@1x | 14.02% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D02 | `/dev/v3/R6-D02` | 1440x900@1x | 25.27% | Fixture opens at campus time line (1 earlier row visible) vs ref scrolled further; Runsheet Studio wordmark; inline editing badge. |
| R6-D03 | `/dev/v3/R6-D03` | 1440x900@1x | 17.61% | Runsheet Studio wordmark + right editor column + inline editing badge. |
| R6-D04 | `/dev/v3/R6-D04` | 1440x900@1x | 20.75% | Bulk grid scroll offset: the reference starts at Doors Open (8:30) and the fixture at Fast Songs (9:00), so rows sit about four rows higher in the fixture and the Add activity footer shifts with them. The rail shows the stacked Runsheet Studio wordmark from the batch addition. Owner: src/v3/bulk/fixtures. |
| R6-D05 | `/dev/v3/R6-D05` | 1440x900@1x | 9.76% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D06 | `/dev/v3/R6-D06` | 1440x900@1x | 13.07% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D07 | `/dev/v3/R6-D07` | 1440x900@1x | 8.84% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D08 | `/dev/v3/R6-D08` | 1440x900@1x | 15.34% | Volunteer running service: slight vertical spacing / scroll offset. |
| R6-D09 | `/dev/v3/R6-D09` | 1440x900@1x | 9.20% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D10 | `/dev/v3/R6-D10` | 1440x900@1x | 9.33% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D11 | `/dev/v3/R6-D11` | 1440x900@1x | 14.07% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D12 | `/dev/v3/R6-D12` | 1440x900@1x | 16.70% | The reference shows the conflicted Detail cell selected with the red tint and no toolbar. The fixture opens that cell in edit mode with the rich-text toolbar (B, I, U, S) and the row grows about 30px, pushing the rows below down. The rail shows the stacked Runsheet Studio wordmark from the batch addition. Owner: src/v3/bulk/fixtures. |
| R6-D13 | `/dev/v3/R6-D13` | 1440x900@1x | 13.79% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D14 | `/dev/v3/R6-D14` | 1440x900@1x | 14.02% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-D15 | `/dev/v3/R6-D15` | 1440x900@1x | 9.05% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-E01 | `/dev/v3/M02` | 390x844@2x | 18.64% | Aliased to M02 (documented entry screen); slight card padding shift. |
| R6-E02 | `/dev/v3/M05` | 390x844@2x | 56.58% | Aliased to M05 (Roster list) in registry; ref R6-E02 had assignment r1 sheet open (as in M06). |
| R6-E03 | `/dev/v3/M12` | 390x844@2x | 16.31% | Aliased to M12 (Services list); slight row spacing shift. |
| R6-E04 | `/dev/v3/B08` | 390x844@2x | 10.29% | Entry screen documented in live-edit/fixtures: Batch result sheet (B08) |
| R6-E05 | `/dev/v3/R6-E05` | 390x844@2x | 12.42% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-G01 | `/dev/v3/R6-G01` | 390x844@2x | 14.28% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-G02 | `/dev/v3/R6-G02` | 390x844@2x | 14.85% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-G03 | `/dev/v3/R6-G03` | 390x844@2x | 12.78% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-G04 | `/dev/v3/R6-G04` | 390x844@2x | 16.64% | Horizontal/vertical end scroll position + footer alignment variance. |
| R6-G05 | `/dev/v3/R6-G05` | 390x844@2x | 36.42% | Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom. |
| R6-G06 | `/dev/v3/R6-G06` | 390x844@2x | 42.64% | Prototype ref shows simulated number/QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom. |
| R6-G07 | `/dev/v3/R6-G07` | 390x844@2x | 41.42% | Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom. |
| R6-G08 | `/dev/v3/R6-G08` | 390x844@2x | 53.29% | Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar at bottom. |
| R6-G09 | `/dev/v3/R6-G09` | 390x844@2x | 13.75% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-G10 | `/dev/v3/R6-G10` | 390x844@2x | 15.49% | Bulk team Platform emphasis: slight column scroll/header spacing variance. |
| R6-G11 | `/dev/v3/R6-G11` | 390x844@2x | 15.22% | Bulk view popover position/scroll variance. |
| R6-G12 | `/dev/v3/R6-G12` | 390x844@2x | 41.93% | Offline strip scrolled above sticky header + grid scroll offset differs. |
| R6-G13 | `/dev/v3/R6-G13` | 390x844@2x | 34.45% | Prototype ref shows simulated QWERTY keyboard (test aid); /dev/v3 renders real CellBar + error mark. |
| R6-G14 | `/dev/v3/R6-G14` | 390x844@2x | 22.52% | Grid vertical scroll position near campus time row differs slightly. |
| R6-G15 | `/dev/v3/R6-G15` | 390x844@2x | 23.63% | View-only hint toast position/grid scroll offset differs. |
| R6-G16 | `/dev/v3/R6-G16` | 390x844@2x | 38.10% | Fixture R6-G16 does not trigger Add activity + simulated keyboard omitted. |
| R6-G17 | `/dev/v3/R6-G17` | 320x640@2x | 13.55% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-G18 | `/dev/v3/R6-G18` | 320x640@2x | 41.96% | Prototype ref at 320px shows simulated keyboard (test aid); /dev/v3 renders CellBar at bottom. |
| R6-G19 | `/dev/v3/R6-G19` | 844x390@2x | 6.69% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-G20 | `/dev/v3/R6-G20` | 844x390@2x | 53.19% | Prototype ref landscape shows simulated keyboard (test aid); /dev/v3 renders CellBar at bottom. |
| R6-P01 | `/dev/v3/R6-P01` | 390x844@2x | 14.75% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P02 | `/dev/v3/R6-P02` | 390x844@2x | 13.31% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P03 | `/dev/v3/R6-P03` | 390x844@2x | 17.21% | Scroll offset + expanded Sermon action row height. |
| R6-P04 | `/dev/v3/R6-P04` | 390x844@2x | 19.21% | Live editing mode: inline "Paolo Reyes is editing" placement + scroll offset. |
| R6-P05 | `/dev/v3/R6-P05` | 390x844@2x | 17.31% | Scroll offset + expanded Sermon editing actions. |
| R6-P06 | `/dev/v3/R6-P06` | 390x844@2x | 24.19% | Toast position + scroll offset after Finish editing. |
| R6-P07 | `/dev/v3/R6-P07` | 390x844@2x | 13.10% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P08 | `/dev/v3/R6-P08` | 390x844@2x | 17.62% | More menu / workspace bar spacing variance. |
| R6-P09 | `/dev/v3/R6-P09` | 390x844@2x | 15.44% | Service picker popover height/spacing variance. |
| R6-P10 | `/dev/v3/R6-P10` | 390x844@2x | 14.79% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P11 | `/dev/v3/R6-P11` | 390x844@2x | 19.48% | Earlier collapsed band scroll offset variance. |
| R6-P12 | `/dev/v3/R6-P12` | 390x844@2x | 19.82% | Volunteer running service scroll offset variance. |
| R6-P13 | `/dev/v3/R6-P13` | 390x844@2x | 25.02% | Volunteer Audio view scroll offset (1 earlier row shown vs 2 in ref). |
| R6-P14 | `/dev/v3/R6-P14` | 390x844@2x | 14.57% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P15 | `/dev/v3/R6-P15` | 390x844@2x | 14.60% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P16 | `/dev/v3/R6-P16` | 390x844@2x | 15.02% | Ended today service scroll/header spacing variance. |
| R6-P17 | `/dev/v3/R6-P17` | 390x844@2x | 18.52% | Template workspace row spacing variance. |
| R6-P18 | `/dev/v3/R6-P18` | 390x844@2x | 3.36% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P19 | `/dev/v3/R6-P19` | 390x844@2x | 4.84% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P20 | `/dev/v3/R6-P20` | 390x844@2x | 13.50% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P21 | `/dev/v3/R6-P21` | 390x844@2x | 29.14% | Offline strip sits above scrolling body rather than pinned under workspace bar. |
| R6-P22 | `/dev/v3/R6-P22` | 390x844@2x | 37.35% | Offline strip scrolled off top + Finish editing toast overlaps bottom View button. |
| R6-P23 | `/dev/v3/R6-P23` | 390x844@2x | 32.37% | Reconnect strip sits above scrolling body rather than pinned under workspace bar. |
| R6-P24 | `/dev/v3/R6-P24` | 390x844@2x | 20.48% | Version history sheet height + focus ring on Close button vs heading. |
| R6-P25 | `/dev/v3/R6-P25` | 390x844@2x | 10.27% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P26 | `/dev/v3/R6-P26` | 390x844@2x | 14.77% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-P27 | `/dev/v3/R6-P27` | 390x844@2x | 17.43% | Next service live scroll offset variance. |
| R6-P28 | `/dev/v3/R6-P28` | 390x844@2x | 14.64% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-S01 | `/dev/v3/R6-S01` | 320x640@2x | 20.99% | 320px read-first scroll offset + line wrapping variance. |
| R6-S02 | `/dev/v3/R6-S02` | 320x640@2x | 18.91% | 320px editing scroll offset + line wrapping variance. |
| R6-T01 | `/dev/v3/R6-T01` | 768x1024@1x | 13.86% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-T02 | `/dev/v3/R6-T02` | 768x1024@1x | 14.21% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-T03 | `/dev/v3/R6-T03` | 768x1024@1x | 33.33% | 768px tablet grid: prototype ref shows simulated keyboard; /dev/v3 renders CellBar. |
| R6-T04 | `/dev/v3/R6-T04` | 1024x768@1x | 16.26% | 1024px timeline: Runsheet Studio wordmark + scroll offset. |
| R6-T05 | `/dev/v3/R6-T05` | 1024x768@1x | 9.18% | Parity within minor font/antialiasing/spacing tolerance. |
| R6-T06 | `/dev/v3/R6-T06` | 1024x768@1x | 11.79% | Parity within minor font/antialiasing/spacing tolerance. |
