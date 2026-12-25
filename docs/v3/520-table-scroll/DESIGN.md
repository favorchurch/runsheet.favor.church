# Issue 520: Table view, the top bars scroll away, and the view buttons say Cards and Table

Revision R1, content hash 5b4d54a3065b, base origin/main b004dfba (2.11.6). Status: GOLD STAMPED for A and C, see STAMP.md.

Open `evidence/compare.png` first: today beside the design at 390, 900 and 1440.

## Request
"Runsheet bulk edit mode: stop keeping upper 3 rows fixed. They start to be on scroll. Also name the "cards" and "table" views pls instead of just icons. Perhaps small font under the icon inside the button. Design it"


## The design
A. One scroll. The service header, the undo bar with the view buttons, and Key roles are the first block inside the table's own scroller. They leave on a scroll down and stay put on a sideways scroll. The column headings stick at the top (8 px position bar above them), Activity stays pinned, the bottom bar stays.
B. Not stamped, kept in the prototype as an option (`&back=1`): after 24 px of upward scroll, one 44 px row returns above the headings: undo, redo, saved state, Cards, Table. It leaves on the next scroll down. It lies over the table and takes no room, so nothing jumps.
C. View buttons read Cards and Table: icon with an 11 px name under it, inside the button. Chosen one: bold name, border and fill. 48 wide, 44 tall under 900 and 40 tall from 900. The pair sits outside the sideways-scrolling toggles, so it never leaves the screen (this also covers issue 482).

## Whole activities visible, Key roles open (px of table in brackets)

| Width | Today | Proposed at rest | Proposed after scrolling |
|---|---|---|---|
| 390 | 2 (171) | 1 (83) | 5 (732) |
| 900 | 2 (161) | 2 (161) | 7 (579) |
| 1440 | 6 (426) | 6 (426) | 10 (779) |

Key roles folded: at rest equal to today (390: 7, 900: 6, 1440: 8); after scrolling 732, 579, 779 px of table against today's 559, 425, 625.
Rows differ in height, so the px figure is the fair comparison.

## Known cost
K1. Phone, Key roles open, at rest: 1 activity instead of 2. Today Key roles is capped at 46% of the screen with its own inner scroll; that inner scroll swallowed the wheel and the swipe, so one natural scroll needs it gone. Key roles is folded by default.
K2. Largest text with Key roles open: no activity at rest at 390 and 900 (today also 0). One scroll shows 4 to 5.

## What stays reachable after scrolling down
Base (A): Add activity, planned end, the text button, the eye button, tab bar or side nav, Show more columns. Undo and redo by keyboard. Share, saved state, view buttons and Key roles need a scroll to the top. Option B brings undo, redo, saved state and the view buttons back on a small scroll up.
Way back up: scroll or swipe, Arrow Up to the first row. Not built in the mock: Ctrl or Cmd+Home does nothing in the grid today; the handoff should make it go to the very top.

## Checked (measured in results.json)
- 390, 820, 900, 1280, 1440, and 320 for the bar: today and proposed, at rest and scrolled, for Key roles open, folded, viewer without edit rights, running service, smallest and largest text.
- Wheel down and back, wheel sideways (lead stays at left 240/0, only the table moves), touch swipe up, sideways and back at 390 and 820, Arrow Down 14 and Arrow Up 14 with the caret kept under the headings, Show more columns after scrolling.
- Page never scrolls (docScroll 0) and is never wider than the screen at any size.
- View buttons: one line, 48x44 or 48x40, name 11 px at every text size, in view at rest at every width including 320 with largest text and with the same-day toggles.
- Header More actions menu and Share sheet open unclipped from inside the scroller at 390 and 900.
- No page errors in any capture.

## Not checked
N1. Pinch zoom and table zoom 50% / 200% with the new sticky offset (the offset is divided by the zoom scale in the mock, not captured).
N2. Phone keyboard up (the rules that hide the header with the keyboard no longer match).
N3. Section heading rows (issue 255) against the sticky headings: no fixture has them.
N4. Real trackpad and real phone; only synthetic wheel and touch.
N5. Screen reader order (the header is now inside the table region).
N6. Dark mode: the app has none.

## Pre-show checklist
W1 current app: pass, real components from b004dfba. W1 breakpoints: pass, all five plus 320. W2 surfaces: Table (planner, viewer, running), Cards (planner, same-day toggles, viewer); Compare and Home have no view buttons. W3 chrome: base adds none; B is an option. W4 v1 parity: nothing removed; Key roles inner scroll dropped (K1). W5 platform: one scroller, keyboard grid kept, ?view= values unchanged; Ctrl+Home and pinch not checked (N1). W6 state: saved state leaves with the header in A, returns in B. W7 Favor conventions: unchanged. W8 density: text size and zoom unchanged; header type stays fixed.

## Where the app names the views in words (all become Cards / Table)
1. View buttons: label and tooltip ("Timeline", "Bulk edit", viewer "Table"), group label "Workspace layout" -> "View".
2. Table region label "Bulk edit. N activities..." and grid label "Bulk edit grid".
3. Table foot note "Same plan as the timeline." -> "Same plan as Cards."
4. Cards list section label "Timeline" (two places in ServiceWorkspace).
5. Test helper layoutButton('Timeline' | 'Bulk edit') and the gallery Primitives labels.
6. Unchanged: ?view=timeline and ?view=bulk in links; Classic editor already says "Table view".

## Build notes found while prototyping (for the handoff)
H1. Key roles body: no max-height, overflow visible, overscroll auto when inside the scroller.
H2. overflow-anchor: none on the scroller.
H3. The header inside .v3-bk inherits the scaled text steps; it must take the fixed steps back.
H4. Lead width comes from the scroller's clientWidth (JS var), sticky left 0, z above the pinned column.
H5. Tests at risk: bulk-foot, zoom (sticky offset under CSS zoom), caret-in-view, layoutButton helper, keyboard-up rules, .v3-ws-bulk > child selectors (bulk.css 24, workspace.css 2092/2098/2214, type-controls.css 20).

## Exact sizes
- View button: min-width 48 (--s7), height 44 (--touch) under 900 and 40 (--cell) from 900, padding 0 4 (--s1), icon over name with a 1 px gap. Icon 18 px under 900, 16 px (--ic-s) from 900.
- Name: 11 px (--t-badge at its fixed value), line-height 1.1, weight 400, weight 700 when chosen, no letter spacing, never wraps. It does not follow the Runsheet text size.
- Chosen button: today's pressed look (border --muted, fill --sunk) plus the bold name. aria-pressed stays. No aria-label or title when the name shows; the group label is "View".
- The pair sits after the sideways-scrolling toggles, outside that scroller.
- Position bar above the column headings: 8 px (--s2), 1 px when all columns fit. The headings stick directly under it. The sticky offset is divided by the table zoom scale.
- Lead block (header, undo bar, Key roles, change bar): sticky left 0, width of the scroller's client width, background --bg, above the pinned Activity column.
- Show more columns: sits at the right of the heading row as today, and rides with it.
- Motion: none in the base. Reduced motion needs nothing extra.

## States
- At rest: looks like today, except the names on the view buttons and Key roles shown in full.
- Scrolled down: column headings at the top, bottom bar pinned from 900, tab bar under 900.
- Scrolled sideways at the top: the lead does not move, the table does.
- Key roles open or folded, viewer without edit rights (view buttons Cards and Table, no undo), running service, smallest and largest text: all in evidence/.
- Same-day toggles at 320: the toggles scroll sideways, the view buttons stay.
