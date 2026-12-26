# Handoff: copy from another service, filter services, Global on every campus, prep start time (#543)

Design R1 is GOLD STAMPED, 2026-12-26 10:48 Manila, by rico-mode main in marathon mode, all four parts. This is main's stamp, not Rico's own. Target: commit 88513930 on branch `design/543-four-additions`, content hash 220eef4a28ab, base origin/main 897896f2, plus corrections S1 to S7. Folder `docs/v3/543-four-additions`: read DESIGN.md first, then STAMP.md. Rico's own words are at the top of this issue and in DESIGN.md.

Pictures are in `evidence/`, named `<scene>-<width>.png`, 67 scenes at 390, 820 and 1440, with one overview per part in `evidence/overview`. How to run the prototype is in PROVENANCE.md. **Where a picture and DESIGN.md differ, DESIGN.md is right.**

## Order
After section headings T5 (#255), which waits for Save and Cancel (#542). Four parts, each live alone, in the order **B, D, A, C**. rico-mode main merges.

## What to build
1. **B Filter services** (scenes `b*`). One line, 44 px high at every width: a filter box, then up to 8 words to press, then "Archived" for planners. It replaces the search box, the type list and the archived row, also under the menu entry Global.
2. **D Prep start time** (scenes `d*`). The line "Prep starts 8:00 AM, 1 hr before 9:00 AM", and a small sheet to change it. It uses the start that is already stored on the runsheet (`ForeignKey` of its channel). No new Rock field. The event's time and its schedule are never written. It replaces A2, "Change start time", of the stamped 309 design.
3. **A Copy rows from another service** (scenes `a*`). A menu entry and one sheet with three steps, with the rules of "Copy rows to another service".
4. **C Global on every campus** (scenes `c*`). Dark rows with the Global mark in Services, on Home and in the runsheet's header, and the server checks C1 to C5.

## Corrections from the stamp (the pictures differ here, build these)
- S1 (A) The count beside Copy rows adds up to the chosen rows: "2 new, 1 updated, 2 kept as they are". It changes when a Replace box is ticked. `a-review` shows "2 new, 1 updated, 1 the same" over five rows.
- S2 (B) The filter box has a small x while it holds text, 44 px to press. `b-youth` has none.
- S3 (B, C) End times in the Services list all use the short form: "ends 11:46AM", "ends 1PM". The pictures mix two forms.
- S4 (B, C) Typing "global" finds every Global row, whatever its name.
- S5 (C) On a phone the runsheet's header shows the full title and its time and date next to the Global mark. The room comes from the "Updated 9:46 AM" label: its tick and the time are enough. `c-sheet-viewer-390` cuts both the title and the date.
- S6 (D) In the Table below 900 the prep line stands above the column header and scrolls away with Key roles. `d-table-foot-390` and `d-table-foot-820` show it at the foot. From 900 the bottom bar stays as drawn.
- S7 "Where this meets Save and Cancel" in DESIGN.md (M1 to M8) is now checked against the stamped 542. Follow that text.

## Access change of part C
YES by rico-mode main on 2026-12-26, for exactly C1 to C5 in DESIGN.md. Viewing only, for people who may already see their campus's services. One test for each limit:
- a campus viewer can open a Global runsheet, and cannot edit it or create one
- no preacher notes
- no Global menu entry for people who do not have it today (`hasBlanketGlobalView` stays as it is)
- a person who only sees the one service they are rostered on gains nothing
- other events stay closed
- a half-made Global runsheet is never listed

Undo: revert the PR. No data changes.

## Exact sizes and looks
Styles are in `prototype/proto543/proto543.css`. All colours are existing tokens except one new orange for text on the dark navigation colour, `#ff9a5c`. Name it in tokens.css.
- Filter line: 44 high, gap `--s2`. Box and chips 32 high, chips press at 44. Box 104 wide under 600, 136 from 600. While typing 55% of the line, 200 from 600. The words fade over 28 px at an edge that has more. The chosen word is `--ink` with `--bg` text.
- Global: ground `--nav-bg`, text `--nav-ink`, muted text `--nav-muted`, hover `--nav-cur`. The mark is a pill with a globe and "Global", and turns light on a dark ground. Text contrast stays 4.5 or more.
- Prep line: 44 high, `--t-s`, line below it in `--rule`. The time is bold, underlined and has a pencil only for those who may change it.
- Copy sheet: the app's `Dialog`, size "wide". Rows at least `--touch` high. Under 600 the count has its own line above the buttons.

## Copy
- A: "Copy rows from another service", "Same day", "Coming up", "Earlier", "Show 3 more", "Preview copy", "Copy rows", "Copying", "Row 14, starts 10:46 AM", "Save first", "Needs a connection", "This service is live. Everyone sees the copied rows at once.", "Not everything was copied."
- B: "Filter", "Archived", "No services match “retreat”.", "Clear filter".
- C: "Global", "6PM MNL".
- D: "Prep starts 8:00 AM, 1 hr before 9:00 AM", "together with the service", "Prep start time", "All move 30 min earlier. Lengths stay the same.", "Planned end", "Prep starts before the service, 9:00 AM, or together with it.", "Could not save the prep start.", "Save the prep start?", "This service is live. Everyone sees the new times when you save."

Names, numbers and times are fixture content. The structure and wording are the target.

## Must hold
- Each part can go live and be reverted alone.
- B sends no new request, and works offline on the list already loaded.
- D: a runsheet with nothing stored still starts 1 hour before, so no existing runsheet changes. Duplicate and Create for several dates keep the same distance to the event.
- A: nothing is written before the last press. The server checks view access on the source and edit access on this runsheet at every step.
- Saving, leaving, clashes and undo follow the stamped 542 (#542).

## Found while designing, for the engineers
- H1 The fixed hour comes from `parseStartTimeFromRunsheetName` in `src/lib/runsheetTime.ts`.
- H2 `src/v3/actions/server/duplicateService.ts` drops the stored start today.
- H3 `servicePhase` in `src/v3/live-edit/lifecycle.ts` is wrong around midnight on both sides. Fix both together with D.
- H4 `fetchAllRunsheetChannels` does not read the "still being filled" marker, which C4 needs.

Line numbers and names are from 897896f2. Architecture, data, tests and performance are the engineers' choice within the repo's rules.

## Acceptance
Match the pictures at 390, 820 and 1440 for every scene, with S1 to S7 applied. The 68 checks in `evidence/checks.json` describe the behaviour to reproduce. If something cannot be matched, or a real conflict with the design appears, stop that part and bring it back to main before changing the target. Final design acceptance of the built screens is a separate step, and so are merge and deploy.

Not checked in the design, to check in the build: a real phone and touch, a screen reader, everything on the server, a new preview after someone else changes a runsheet during a copy, a campus change with a filter on.
