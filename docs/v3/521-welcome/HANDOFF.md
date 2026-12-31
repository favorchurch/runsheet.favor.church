# Handoff: first-time welcome for look and text size, Green becomes Rosemary (#521)

Design r1, option A, is GOLD STAMPED (2026-12-26, by rico-mode main in marathon mode, not Rico's own stamp). Revision 569fe7d56d5c4349d92000907b429f1e26eb578bd5dee9ca50ac53a6d5b4e148 (sha256 of MANIFEST.sha256). Design folder: `docs/v3/521-welcome` on branch `design/521-welcome`. Open DESIGN.md first, pictures are in `evidence/shots`, the mock component is `reference/src/v3/welcome/Welcome.tsx` with styles in `studio/app/prototype.css`. The build has not started and comes after #520, because both touch `src/v3/type-controls`.

Rico's ask: "Runsheet: create a modal onboarding for first time (even those who haven't onboarded) for them to choose their preference theme (rosemary or classic) where rosemary is the green (yes rename it). And also the size"

## What to build

1. Rename: `LOOK_NAMES.green` becomes "Rosemary". The stored value stays `green`. This changes the Aa sheet's look button and its spoken "Look: Rosemary".
2. The welcome dialog, on the app's own `Dialog` (size "sheet").

## Exact sizes

- Container: bottom sheet with grabber under 600px. Centred dialog from 600px, the Dialog's standard width (512px). Height 477px at 320 wide, 459px at 390, 452px from 600 up. The height must not change with text size or look.
- Body: padding 16px (the Dialog's), 16px between the look cards, the size block and the note.
- Look cards: two equal columns, gap 12px, radius `--r2`, surface background. Unselected border 1px `--rule-2`. Selected border 1px `--ink` plus inset 1px `--ink`. Hover on an unselected card: ink border. Focus: the app's focus ring.
- Preview: 84px high, text 10px, in that look's own colours whichever look is on. Nav strip 18px with an 8px accent square and "MNL 9AM" at 9px bold. Three rows of 22px: "9:00 Countdown" (past: sunk background, muted name), "9:05 Worship", "9:25 Welcome". Colours per look are in prototype.css and must come from the tokens in the build.
- Name row: min-height 44px, padding 0 12px, 16px radio circle, 8px gap, name in bold at `--t-m`. Selected circle: ink fill with a 3px surface ring.
- Sample line: box fixed at 56px high, 1px `--rule` border, radius `--r1`, padding 0 12px, one line, name ellipsis. Time and duration at `--tc-s`, name bold at `--tc-b`, each multiplied by the chosen step's scale. Follows the saved font.
- Size control: the Aa sheet's own `.tc-size` (A−, percent, A+), 44px targets, 8px under the sample.
- Note: `--t-s`, line-height 1.4, muted.
- Footer: the Dialog's footer with one primary button. Full width under 600px, right-aligned from 600px.

## Copy

- Title: "Look and text size"
- Radio group label: "Look". Options: "Rosemary", "Classic".
- Size buttons: "Smaller text", "Larger text". Group label: "Runsheet text size". Percent shown: 63, 75, 88, 100, 113, 125, 150%.
- Note: "Change these any time with the Aa button on a runsheet."
- Button: "Done". Header button: "Close".
- Spoken (polite status): "Look: Rosemary", "Look: Classic", "Text size: Large, 113%" (step name, then percent).

## States and behaviour

- Preselected: the saved look and size, else Rosemary and 100%.
- Choosing applies behind the dialog and saves at once (`setLook`, `setTypePrefs`). No separate save.
- Size ends: the button is marked `aria-disabled` at 63% and 150%.
- Closes by Done, Close, Escape, a tap outside, dragging the sheet down, and Back (stays on the page). Every close keeps the settings and writes `runsheet.welcome.v1 = "1"` in localStorage.
- The seen key is written on close, never on open. A reload with the dialog open shows it again.
- Storage blocked: the welcome never shows.
- Focus starts on the chosen look. Tab order: looks (one stop, arrow keys switch and choose), Smaller text, Larger text, Done, Close.
- Reduced motion: opens in its end state.
- No flash of the wrong look: decided on the client after hydration, no server markup, the head boot script is unchanged.
- When: decided once on arrival at a page after sign-in. Shows on Home, Services and Roster. Waits, without recording seen, on any runsheet page (Timeline, Table, Compare, live or not, shared link, viewers), on any page while a service is running, and when another dialog is open. Never on sign-in or error pages. Never opens in the middle of a page already in use.
- Not included: tour, font choice, per-person record (later option, needs a server change).

## Conditions from the stamp

- S1 Round the footer's bottom corners in the app's Dialog from 600px, and check the other dialogs that have a footer.
- S2 Accepted limit: someone who only ever opens runsheet links never meets the welcome. No workaround.
- S3 Seen key on close only (above).
- S4 Check with a real screen reader, Safari, a real phone's sheet drag and a browser that blocks storage. None of these were checked in the design.

## Tests at risk

- T1 `TypeControls.test.tsx`, `TypeControlsLook.test.tsx`, `look.test.ts` assert the name "Green".
- T2 prefs, boot, lookHydration, lookCrashPage and lookFixtures tests: the new storage key and client-only mount must not change boot output or server markup.
- T3 Browser tests that land on Home, Services or Roster with empty storage will meet the dialog and its focus trap. Seed `runsheet.welcome.v1` or close it.
- T4 Fixture and visual baselines of Home, Services and Roster, for the same reason.

## Acceptance

Match the pictures at 320, 390, 820 and 1280 in both looks at smallest and largest text. The 46 checks in `evidence/checks.json` describe the behaviour to reproduce. If something cannot be matched, stop that part and bring it back for a corrected design before changing the target.

Also outside the app: tutorial chapter 08 ("Choose the Green or Classic look, and pick a font.") needs a new line once the build is live.
