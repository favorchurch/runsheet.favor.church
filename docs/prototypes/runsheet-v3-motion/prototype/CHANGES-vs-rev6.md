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
