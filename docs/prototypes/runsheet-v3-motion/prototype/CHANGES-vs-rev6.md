# Motion and gestures revision: what changed from revision 6

Base: Gold Stamped revision 6, `.scratch/runsheet-v3-rev6-design/prototype`, `sha256:52ab04b0f2ecd0d80e2df26f63589aa7aba2430075f7c5569619aec2ff47053f`. Verified before copying (0 files differ). Not edited.
This copy: `.scratch/runsheet-v3-motion-design/prototype`. Its hash is in RECEIPT.md.
Base chosen by Rico on 2026-12-14 (ask b54c74, Q1-A): revision 6, not revision 5 as the brief first said.

## Scope asking for a Gold Stamp
SPEC.md section 14: the motion system, activity swipes, long-press reordering, the editor transition, assignment gestures and the decline dialog, first-use hints, local versus remote change rules, live and sync rules for motion, accessibility equivalents.

## Files
| File | Change |
|---|---|
| motion.js | New. Spring tokens, the three modes, keyed row movement across re-renders, enter and exit of sheets, dialogs, popovers, editor and toast, screen transitions, tab mark, sync chip, holding updates while a finger is down |
| gestures.js | New. Row swipe, long press, drag reordering with time preview and cancel zone, sheet drag, hints, reorder actions, prototype poses |
| boot.js | New. The boot block moved out of main.js so it runs after gestures.js |
| core.js | Render calls the motion layer before and after. New state: sort, tip, motion, slow, held. Tip row. Toast leaves with motion |
| main.js | Route carries a transition and remembers scroll for Back. softRefresh waits for gestures and running row motion, and keeps focus. respond, declineAsk, declineKeep, declineGo. Local actions carry an intent. Local move, duplicate and undo no longer set the orange tint |
| service.js | timeline(): swipe action buttons and a sliding content wrapper for editable rows only, reordering markup, row keys. Workspace bar: reordering state. Tip row |
| screens.js | asgRow(): swipe action buttons for eligible rows. Row and section keys |
| overlays.js | Sheet key and grabber. Decline dialog with a reason list. "Reorder activities" in the row menu and the More menu. Prototype controls for motion, hints, clock, remote move |
| styles.css | One appended block, "motion and gestures revision". Older overlay keyframes switched off. Toast button is 44 px |
| index.html | Three script tags, title |
| SPEC.md | Section 14 appended |
| renders/ | 59 new MG renders. The 84 revision 5 screens and 76 revision 6 screens rendered again on this code |

Not changed: data.js, icons.js, logo.js, signin.js, manage.js, logo/, fonts/, options/. No new colour tokens. Two literal colours are used on swipe actions: `#485347` (the existing muted token value) and `#eef3ea` (the existing navigation ink value). No new icons: all seven used were already in the set.

## Screens that look different at rest from revision 6
- Bottom sheets under 600: a 36 px grabber at the top.
- Decline dialog: reasons are a list of five rows, not a drop-down.
- Toast with Undo: the button is 44 px tall (was 32).
- Rows moved, duplicated or restored by you no longer flash orange.
Everything else is identical at rest. The differences are in motion and in states that did not exist before.

## Review changes, 2026-12-14 (after Rico's first review of revision 889d1ab8)

Rico: "Animations have some flickering. Background colors changing shouldn't be distracting or shouldn't change at all when transitioning states. I want top bar and bottom bar esp on mobile to be more static and only the active pane indicators animating for them." Full detail: SPEC 14.20.

| File | Change |
|---|---|
| motion.js | Screen changes are one fade through of the body. Bars are never animated and are not part of the outgoing ghost. Tab, rail and workspace-view marks slide. Editor opens and closes as one clipped panel, no flying title. No colour washes. Save state changes in place. Scroll shift taken out of row movement. `quiet()` and `whenQuiet()` hold timed re-renders until nothing is in flight |
| gestures.js | A closing swipe row stops at rest. Accept springs the row back, no wash. Hint waits for quiet. Pose helper fix for the cancel-zone render |
| main.js | View switch, loading, role and service picker use the fade through. Rock replies wait for quiet |
| core.js | Offline strip sits under the page bar under 900. "Sending" under 480 px |
| styles.css | Block "review changes 2026-12-14": no transitions in bars, fixed bar heights, sliding view mark, page cannot be widened, colour changes removed |
| SPEC.md | 14.20 added, earlier lines in 14 rewritten to agree |

Screens that look different at rest from revision 889d1ab8:
- Services page bar under 900 is 104 px tall like the other tabs (was 77).
- Workspace bar is the same height in every state (1 to 2 px taller in read-first and reordering).
- Offline strip on Home, Roster and Services under 900 is below the page bar.
- Reordering: no sunk background behind the list, no white fill on the selected or lifted row. Cancel zone keeps the bar colour and shows a ring when active.
- "Reordering" count hidden under 420 px. "Sending" tag short under 480 px.
- A row changed by someone else no longer tints orange for 1.6 s (revision 6 behaviour removed). Dot, change line and toast stay.

## Review changes, 2026-12-15 (after Rico's review of revision 6fdf5e42)

Rico: "Top bar in home/roster/services should be sticky on top. Then services should not have empty space by the bottom of its top bar." and "\"Editing is off during service\" I need you to hide this when scrolled (not sticky on top),and add an edit button also within the runsheet dotted menu before Share". Full detail: SPEC 14.21.

| File | Change |
|---|---|
| styles.css | Two blocks "review changes 2026-12-15": the page bar is sticky at every width, the offline strip sticks under it under 900, the reading row under the header |
| screens.js | Services second line for people with several campuses |
| service.js | Reading row is also rendered under the header for widths under 900 |
| overlays.js | "Edit" as the first item of the More menu while reading a running service |
| core.js, main.js | Focus goes to the copy of a control that is on screen |
| SPEC.md | 14.21 added, the workspace bar table in section 13 updated |

Screens that look different at rest from revision 6fdf5e42:
- Services, several campuses: a second line under the title, every width.
- Home, Roster, Services at 900 and up: a 1 px rule under the title block.
- Running service, reading, under 900, opened at the current activity: the header is one row. The reading row is at the top of the runsheet.
- More menu while reading a running service: "Edit" first.
