# Runsheet 521: first-time welcome for look and text size, and Green becomes Rosemary

Status: AWAITING GOLD STAMP (revision r1, 2026-12-26). Design only. Nothing is built, merged or deployed.
Issue: https://github.com/favorchurch/runsheet.favor.church/issues/521
Built from the app at origin/main b004dfbad20ad4059c3b7cb7601c3f98cfabf62e.

## The ask (Rico, 2026-12-25)

"Runsheet: create a modal onboarding for first time (even those who haven't onboarded) for them to choose their preference theme (rosemary or classic) where rosemary is the green (yes rename it). And also the size"

## Recommended design (A)

One small dialog, the app's own Dialog (src/v3/ui/Dialog.tsx, size "sheet"). Two questions, nothing else.

| Part | Spec |
|---|---|
| Container | Under 600px wide: bottom sheet with grabber, full width. From 600px: centred dialog 512px wide (the app's standard width). Measured height: 477px at 320 wide, 459px at 390, 452px from 600 up. The height never changes with text size or look. |
| Title | "Look and text size" (h2, the dialog's standard header with the X button, label "Close") |
| Look | Radio group labelled "Look". Two cards side by side, gap 12px. Each card: an 84px preview drawn in that look's own colours (nav strip 18px "MNL 9AM", three 22px rows: 9:00 Countdown as past, 9:05 Worship, 9:25 Welcome), then a 44px name row with a 16px radio circle and the name in bold. Names: "Rosemary", "Classic". Selected card: 2px ink border and filled circle (not colour alone). Unselected: 1px rule border. |
| Text size | A sample Timeline line, "9:05AM  Worship  20 min", in a fixed 56px box, drawn at the chosen size. Under it the Aa sheet's own control: A− button, percent, A+ button (44px targets, labels "Smaller text" and "Larger text"). Seven steps: 63, 75, 88, 100, 113, 125, 150%. At either end the button is marked unavailable. |
| Note | "Change these any time with the Aa button on a runsheet." (small, muted). The Aa button exists only on runsheet pages, so the line says where. |
| Finish | Footer with one primary button, "Done". Full width under 600px, right-aligned from 600px. |
| Spacing | Body padding 16px, 16px between the look cards, size block and note. 8px between sample and control. |

Behaviour:

- B1 Choosing applies at once behind the dialog and is saved at once, exactly as the Aa sheet does (setLook, setTypePrefs). There is no separate save.
- B2 Preselected is what is in effect: a saved look and size if there are any, else today's defaults (Rosemary, 100%). Someone who already chose finishes with one tap on Done.
- B3 Closes by Done, the X, Escape, a tap outside, dragging the sheet down, or Back. Every close keeps the current settings, records the welcome as seen and never shows it again. Opening saves nothing.
- B4 "Seen" is one new localStorage key on the device, runsheet.welcome.v1 = "1". Once per device. If storage is blocked the welcome never shows, because "once" could not be kept.
- B5 Spoken: "Look: Rosemary", "Look: Classic", "Text size: Large, 113%" in a polite status region.
- B6 Focus starts on the chosen look. Tab order: looks (one stop, arrow keys switch and choose), Smaller text, Larger text, Done, Close. Focus is trapped and returns to the page on close (the Dialog does this).
- B7 Reduced motion: opens in its end state (the Dialog's own rule).
- B8 No flash of the wrong look: the look is still set by the head boot script before first paint. The welcome is decided on the client after hydration and adds no server markup.

When it shows (rule W):

- Decided once on arrival at a page, after sign-in, on the client.
- Shows on Home, Services and Roster.
- Waits (does not open, is not recorded as seen) on any runsheet page (Timeline, Table, Compare, live or not, shared link, viewers), on any page while a service is running, and when another dialog is already open. It opens on the next arrival at a calm page.
- Never on sign-in or error pages.
- Checked once per arrival only. It never appears in the middle of a page someone is already using.

Not included, on purpose: no tour, no font choice (it would be a third question and its default differs by surface), no per-person record (needs a server change, later option only).

## Alternative (B)

The same dialog without the Done button. It closes by the X, a tap outside, Escape, Back or dragging down. About 68px shorter (about 380px from 600 up). It follows the "no Done when an outside click closes" preference (D45). A is recommended because the brief asks for a clear finish button and a first-time user on a phone may not know a tap outside closes.

## Green becomes Rosemary

The stored value stays "green". Only what a person reads or hears changes.

| Code | Place | Now | Becomes |
|---|---|---|---|
| G1 | src/v3/type-controls/look.ts LOOK_NAMES.green: the Look button in the Aa sheet | Green | Rosemary |
| G2 | Same constant: spoken "Look: Green" in the Aa sheet | Look: Green | Look: Rosemary |
| G3 | tutorials/follow/chapters/08-make-it-yours.json: "Choose the Green or Classic look, and pick a font." | Green | needs a new line (tutorials pane, main decides) |

Not person-facing, left alone: tutorials/app.mjs:116 (code comment), docs/design/307-undo-redo/DESIGN.md and docs/design/308-apply-to-day/CONTRAST.md (history), .trail learnings (never edited), CSS and token comments.

## Tests at risk for the build

- T1 Name tests: src/v3/type-controls TypeControls.test.tsx, TypeControlsLook.test.tsx, look.test.ts assert "Green".
- T2 prefs, boot, lookHydration, lookCrashPage, lookFixtures tests: a new storage key and a new client-only mount must not change boot output or server markup.
- T3 Browser tests: any Playwright or acceptance flow that lands on Home, Services or Roster with empty storage will meet the dialog and its focus trap. They must seed runsheet.welcome.v1 or close it.
- T4 Fixture and visual baselines of Home, Services and Roster, for the same reason.

## Pre-show checklist

- W1 Built from the current app: pass. The prototype renders the app's real fixtures, tokens, Dialog, Button, boot script and Aa control from origin/main b004dfbad20ad4059c3b7cb7601c3f98cfabf62e. Only two files are mock edits (mock.patch).
- W1 Every breakpoint: pass. 320, 390, 820, 1280 captured in both looks. First revision, so nothing earlier to compare.
- W2 Every surface: pass. Welcome on Home, Services, Roster. Rename shown in the Aa sheet on Timeline and Table. Choices reach every surface because they use the existing look and size stores.
- W3 No extra chrome: partly. A keeps Done at the brief's request. B removes it. No Default label, no tour, no font row.
- W4 v1 parity: not applicable. Nothing is replaced. The Aa sheet keeps everything it has.
- W5 Platform conventions: pass. Back closes it and stays on the page, Escape, tap outside, drag down, radio arrow keys.
- W6 State at a glance: pass. A running service is never covered. Shown in the waits pictures.
- W7 Favor's conventions: pass. "MNL 9AM", "9:05AM", made-up names only.
- W8 Density: pass. Smallest text is 63%. The dialog itself stays at the app's fixed interface size.

## Evidence

- Pictures: evidence/shots, 45 files, named <scene>-<width>.png. Classic pictures were taken with the look saved before load (header colour #141414 logged per shot).
- Behaviour checks: evidence/checks.json, 46 of 46 pass (opening, preselection, focus, tab order, arrow keys, apply and save at once, announcements, size ends, fixed height, the five closes, no return, returning Classic 125%, the four waits, Aa rename, fit at 4 widths x 2 looks x smallest and largest, reduced motion).
- Not verified: a real screen reader (roles, labels and announcements were checked in the DOM only), real phones (touch drag of the sheet, safe areas), Safari and Firefox, a real signed-in session, storage-blocked browsers, the Compare page (covered by rule, no picture).

## Coverage map

| Scene | Widths |
|---|---|
| welcome-first-rosemary | 320, 390, 820, 1280 |
| welcome-returning-classic-125 | 320, 390, 820, 1280 |
| welcome-smallest / largest, rosemary and classic | 320, 1280 (largest rosemary also 390) |
| welcome-pick-classic-applies-behind | 390, 1280 |
| welcome-services, welcome-roster | 390, 1280 |
| welcome-focus-keyboard | 1280 |
| welcome-reduced-motion | 390 |
| after-done-home | 390, 1280 |
| waits-live-runsheet, waits-viewer-shared-link, waits-home-live | 390, 1280 |
| waits-table | 820, 1280 |
| aa-rosemary-timeline (and classic), aa-rosemary-table | 320 to 1280 |
| altB-no-done | 390, 1280 |

## Notes for the build

- N1 From 600px the app Dialog's footer paints square corners over the rounded dialog. The prototype rounds the footer's bottom corners (prototype.css). The build should do the same in the Dialog or for this dialog.
- N2 Issue 520 files and the names Cards and Table are untouched.
