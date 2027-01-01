# Stamp: #307 Undo and Redo in the Timeline, proposal R1

- Stamp: stamped by rico-mode under Rico's marathon rule.
- Date: 2026-12-23
- sha256 of MANIFEST.sha256: f48fe0deb29fe8f487de692b9f0764b2462c57ee47b0bf8030e21d3eda2864d0
- Reviewed from DESIGN.md, mock.patch and 10 of the 16 captures, not a full click-through. A1 to A7 accepted as drawn.

## Conditions

1. The toggles captures show 4PM selected while Undo and Redo are visible and the Timeline and Bulk edit switch is missing. That is not a state the app may show: a selected toggle is Compare, and A1 hides Undo and Redo there. Build A1, not that picture. Capture the real state for the visual review: three toggles, none selected, with the switch, at 360 and 390 px. The switch must stay reachable and every button must keep its full size.
2. Wherever the buttons are hidden (viewer, reading a running service, Compare, reordering), and while a dialog or sheet is open, the keys do nothing to the history either.
3. One history per service. Opening another service starts an empty one, and an Undo can never write to a different service.
4. Undoing a delete brings back the whole activity: its place, people, songs and every team note. Undoing a people change puts back exactly the people who were there, and sends nobody a message.
5. If Rock refuses a step or the device is offline, the step is not lost or marked done, and the toast says what happened.
6. A5 also covers changes made by Version history restore: a step that no longer matches is skipped and named, never forced.
7. Start time and column layout are left out because the new view has no editor for them yet. Note on issue 309 that they join this history when built, so the parity gap is not forgotten.
8. Check 360, 390, 820 and 1440 with no sideways page scroll (only the bar scrolls), and in Safari's engine (WebKit).
