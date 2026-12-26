# Issue 542: Save and Cancel for new activities and edits

Revision R1, base origin/main 897896f2. Status: AWAITING GOLD STAMP. Design only, nothing in src/ on this branch is changed.

Open first: `evidence/shots/t-changed-1440.png`, `t-changed-390.png`, `c-new-1440.png`, `c-changed-390.png`, `t-review-820.png`, `t-leaving-390.png`.

## Request
Rico, 2026-12-26: "Runsheet: new activities shouldn't save immediately. There should be a save / cancel . Also edits should be like that." For the Table view: "One save for all and make sure to capture when things aren't saved and they try to exit."

## The rule
Nothing typed, picked, dragged or deleted in a runsheet is stored until the person presses Save. Until then it is a draft on this device and nobody else sees it.
- Cards: one activity at a time. The activity editor has Cancel and Save.
- Table: one draft for the whole table. One bar with the number of changes, Cancel and Save.
- One exception, named on screen: Key roles (K1 below).

## The design

### D1 New activity (Cards)
Add activity opens the editor titled "New activity" with the line "Draft. Others see it after you save." The row is in the list at its place with a dashed edge and the tag "Draft not saved". Nothing is sent to the server. Save creates it with everything typed, in one step. Cancel removes it and leaves nothing. Add above, Add below and Duplicate open the same draft (Duplicate starts filled with the copy).

### D2 Activity editor (Cards, and over Compare)
- Foot: Cancel and Save, replacing Done. Save is off until something changed.
- "Changes save as you type." is gone. Under the title: nothing when clean, "Not saved yet." after a change. Each changed field says "Changed" beside its label.
- The row behind the editor keeps the stored values until Save.
- X, Escape, the scrim, Back and any link, with changes: the dialog D5. Without changes they close as today.
- Cancel with changes closes at once and shows "Changes to MC2 discarded · Undo" for 10 seconds. Undo opens the editor with the changes back. No confirm step.
- Ctrl or Cmd+S saves. Ctrl or Cmd+Z inside the editor undoes typing only.
- Opening another activity's Edit while this one has changes: the dialog D5.

### D3 Table: one bar
- The bar shows only while there is something to save (W3). It reads "6 changes not saved", Cancel, Save. Under 480 wide: "6 changes", Cancel, Save.
- Place: under 900 it sits directly above the tab bar and the text and eye buttons ride above it. From 900 it sits on top of the pinned table foot, so Add activity and the two buttons stay free. Height 56 under 900, 48 from 900.
- The header chip says "6 not saved" in place of "Saved · 9:46 AM", so the state is still seen when the bar is the only thing on screen and the other way round (issue 520 S1).
- Changed cell: soft orange fill and an orange corner mark. New row: orange left edge, fill, tag "New". Moved row: the same with "Moved up 1". Deleted row: stays in place, struck through, greyed, tag "Deleted · Restore", and leaves at Save.
- Table foot note: "Same plan as Cards. Nothing is stored until you save." (was "Cells save as you type.").
- Cancel drops the whole draft at once and shows "6 changes discarded · Undo" for 10 seconds.
- Keys, as in Excel: Enter keeps the cell in the draft and moves down. Shift+Enter is a new line in a text cell. Tab moves right. Escape drops what was typed in the open cell and keeps the rest of the draft (today Escape keeps the text: this changes). Escape with no cell open does nothing. Ctrl or Cmd+S saves. Ctrl or Cmd+Z and Shift+Z step through the draft and store nothing.
- Add activity, insert above or below, move, drag, delete, cut, paste, format, people and song picks in a cell: all join the draft.

### D4 Save, and when it goes wrong
- Saving: bar "Saving 6 changes", both buttons off, chip "Saving". The grid cannot be typed in for that moment.
- Saved: bar "Saved" for 2 seconds, then it leaves. Chip "Saved · 9:47 AM". Marks clear. One save is one version in Version history and one "Apply to the day's other services" offer, not one per cell.
- Failed: red bar "Could not save · 6 changes are still here", Cancel, Try again. Every mark stays.
- Partly failed: what was stored loses its mark. What was not keeps a red frame and "Not saved". Bar "1 not saved · 5 saved", Cancel, Try again.
- Editor: Save shows "Saving" in the button. Saved closes the editor. Failed keeps it open with "Could not save. Your changes are still here." and Try again. Partly failed names the field: "Duration is not saved. The title is saved."
- Offline: the draft goes on. Bar "6 changes · offline, kept on this device", Save off. Back online, Save is on again. Nothing is sent without the press.

### D5 Leaving with unsaved changes
One dialog, the same everywhere: "Save 6 changes?" (editor: "Save changes to MC2?"), "They are not stored yet, and nobody else sees them.", buttons Keep editing, Discard, Save. Focus starts on Keep editing. It opens on: header Back, browser Back, Cards or Table or a compare toggle, the service picker, any nav link, sign out, Version history, Share and Export PDF, and in the editor X, Escape and the scrim. Save stores and then goes where the person was going. If that save fails the person stays.
- Closing or reloading the tab: the browser's own warning.
- Phone: that warning is not reliable, and a phone can drop the tab in the background. So the draft is written to the device at every change. Next time that person opens that runsheet on that device: "Pick up your unsaved changes?", "6 changes to this runsheet from 9:41AM today were not saved.", Discard or Continue. Continue opens the view the draft was in, with every mark back. Nothing is stored by Continue.
- The draft is kept per person, per runsheet, per device until it is saved or discarded. Sign out with Discard removes it. A second tab of the same runsheet shows the same draft dialog instead of a second draft.

### D6 Two people
Other people's saved changes still arrive every few seconds and show with the dots the app has today. They fill in around the draft.
- Someone saves a cell that is changed here: the cell gets an amber frame and "Paolo saved 6 min". Bar "1 to review · 6 changes not saved", and Review takes the place of Save. Review shows both: "Yours, not saved: 4 min" and "Paolo Reyes, saved 9:44AM: 6 min". The person picks one, then "Save 6 changes". Nothing is overwritten without that pick.
- In the editor: the note under the field with both values, Keep mine and Use Paolo's.
- Someone deletes a row that is changed here, or moves the same row elsewhere: the same Review list, with the cards the app has for offline changes ("Edited here, deleted by someone else", "Moved to different places").
- Others see "Mara is editing" as today. They never see the draft.

### D7 During a service
The same rules. Editors may edit during a service. The team's screens change at Save, not while typing, which is the point of the request. The Live mark, the orange tab and the time line are untouched (W6).

### D8 Read only
A viewer sees no bar, no Save, no marks and no drafts. Unchanged from today.

## Draft or stored at once

| Thing | Cards | Table | Why |
|---|---|---|---|
| New activity, duplicate | Draft, in the editor | Draft | Rico's request |
| Title, duration, people, detail, song, team notes | Draft, in the editor | Draft | Rico's request |
| Delete activity | Stored after its own confirm, Undo in the toast | Draft: row struck through until Save | Cards has no bar, and the confirm is the deliberate press. On the Table everything waits for the one Save |
| Move | Reordering mode: its bar gets Cancel and Save in place of Done. Move up or down in a row menu enters it | Draft | No order change reaches the team half done |
| Undo, redo | Steps back saved changes one at a time, stored at once, toast names it | Steps through the draft, stores nothing. With no draft, Undo of a saved step becomes a draft change | On Cards one press undoes one saved thing. On the Table nothing is stored outside Save |
| People on an activity | Draft, in the editor | Draft | It is text on the runsheet, not the roster |
| Key roles | Stored at once | Stored at once | K1 |
| Preacher notes files | Stored at once | n/a | A file upload, with its own confirm on delete |
| Compare: a time edit | The editor over Compare, Cancel and Save | n/a | Compare has no inputs of its own |
| Section headings (issue 255) | A heading is a row: its editor has Cancel and Save | Draft | Same rule as activities |
| Version history Restore | Stored after its own confirm. With a draft open, D5 first | Same | It already asks |
| Aa text size, look, columns shown | Stored at once on the device | Same | A view setting, not the runsheet |

### K1 Key roles: stored at once, in both views
Reason: a linked key role is the Rock roster, the same record the Roster page writes at once with Undo. One person's rostering gets one rule across the app, and a roster write cannot ride inside a runsheet save that may partly fail.
- Made clear on the Table: Key roles is its own block above the grid. While a draft is open its foot says "Key roles are stored when picked. They are not part of Save." The picker keeps "Saving to the Rock roster", "Saved to the Rock roster." and its own Undo. The bar counts table changes only.
- What the person in the role sees: the assignment is on their Roster right after the pick and they are asked the usual way, as today. A mistaken pick is taken back with the picker's Undo.
- Not verified here: whether Rock sends the person a message at the pick. If it does, K1 still stands, and the handoff should say so in the picker.

## States covered (each at 390, 820 and 1440, in evidence/shots)

| State | Table | Cards and editor |
|---|---|---|
| Draft open | t-changed | c-new |
| Changed | t-changed, t-live | c-changed, c-live |
| Saving | t-saving | c-saving |
| Saved | t-saved, t-rest | c-saved |
| Failed | t-failed | c-failed |
| Partly failed | t-partly | c-partly |
| Conflict | t-conflict, t-review | c-conflict |
| Leaving | t-leaving | c-leaving |
| Draft found again | t-found | c-found |
| Read only | t-readonly | c-readonly |
| Also | t-offline, t-roles, t-cancelled | c-cancelled, c-reorder |

## Text that says saving is automatic (all change with the build)
App:
1. `src/v3/editor/ActivityEditor.tsx:140` "Changes save as you type." -> removed, see D2. "Offline. Saved on this device." -> "Offline. Kept on this device."
2. `src/v3/bulk/BulkGrid.tsx:1420` "Same plan as Cards. Cells save as you type." -> "Same plan as Cards. Nothing is stored until you save."
3. `src/v3/sync/SyncChip.tsx` header chip: adds "6 not saved" for a draft. "Saving", "N to review", "Offline" stay.
4. `src/v3/cell-bar/state.ts:16-22`, `src/v3/sync/SyncChip.tsx:66-92`, `src/v3/workspace/ActivityItem.tsx:58-60` field and row notes "Saving", "On this device only", "Saved on this device, not synced": replaced by "Changed" and "Not saved".
5. `src/v3/live-edit/finishMessage.ts:15-25` "Editing is off. Your changes are saved." and its variants: unreachable today, remove or reword.
6. `src/v3/offline/OfflineWorkspace.tsx:619-691` "N changes are not saved yet.", "Stay on this page until it says Saved.", "Restore unsaved changes": replaced by the bar and the D5 draft dialog. Line 645 "Edits stay on this device until you reconnect." -> "Changes stay on this device until you save."
7. `src/v3/history/VersionHistory.tsx:253` "Every saved change is a version." stays true: one Save is one version.
8. `src/v3/recovery/UpdatePrompt.tsx` "Copy any unsaved text, then reload." -> the draft is on the device, so "Your unsaved changes are kept. Reload."
9. Unchanged, Key roles (K1): `src/v3/workspace/RolePicker.tsx:295-299` "Each change saves to the Rock roster.", "Saving to the Rock roster", "Saved to the Rock roster.", "Saved on the runsheet only."
10. Code comments that say the same: ActivityEditor.tsx doc comment, `OfflineWorkspace.tsx:165`, `BulkGrid.tsx:151`.
11. Not in scope: the classic editor (`src/components/runsheet/`) already has a Save button and its own leave dialog. The Roster page keeps saving at once.
12. Earlier design mocks that quote the old text: `docs/v3/255-sections/mock.patch:201,327`, `docs/v3/520-table-scroll/prototype/mock.patch:104-105`.

Tutorials (the plan in rico-mode `state/briefs/runsheet-tutorials-plan-1224.md`, chapters in the tutorials-1224 worktree):
- T1 plan line 149, voice: "Tap a row, then Edit. Changes save as you type, so there's no save button." Must change.
- T2 plan lines 184-185: the chip "Saved · 9:46 AM", "Saving", "1 not saved · Retry", voice "The chip at the top always tells you where you stand: Saved, Saving, or Not saved with a Retry." and "Your team sees the change right away". Must change: the team sees it at Save.
- T3 plan line 189, voice: "Your edits stay on your device and sync when you reconnect." Must change: they stay until you save.
- T4 plan lines 160-161: "Each change saves to the Rock roster." and "This saves to the Rock roster, so the person gets asked the usual way." Stay true (K1).
- T5 plan line 115 (team grid) "every change you make is saved to Rock." and chapter `03-my-roster.json:35` "Rock confirms it right away." Roster page, stay true.
- T6 plan line 169 "Every saved change is kept." Stays true.
- No recorded chapter file has save wording for editing a runsheet yet. Chapters 08 and 10 speak of device settings and offline reading only.

## v1 parity (W4)
Classic had one Save for the table and a leave dialog with Save and Leave. This brings both to V3. Nothing else of v1 is removed: rich text, undo and redo, rows, song search and links stay. Changed: Escape in an open cell now drops the typing.

## Pre-show checklist
- W1 current app: pass. Real components from 897896f2 with three patched files and one stylesheet. All three widths captured for every scene.
- W2 surfaces: Table, Cards, the editor over Compare (same editor), Reordering, Key roles, viewer. Home and Roster have no runsheet edits.
- W3 chrome: the bar exists only while there is a draft. Done became Cancel and Save, as asked. Cancel has no confirm, Undo instead. One dialog for every way out.
- W4 v1 parity: above.
- W5 platform: Excel keys kept, Ctrl or Cmd+S, Back asks first, browser warning on close, ?view= unchanged.
- W6 state: Live mark untouched (t-live, c-live). The chip carries the draft state on every width.
- W7 Favor conventions: new text uses 9:41AM. The app's existing "9:46 AM" chip is left as it is.
- W8 density: nothing added to rows except one tag on new, moved and deleted rows.

## Checked
tools/checks.mjs, 21 of 21 pass (evidence/checks.json): Save, Saving, Saved by themselves, the leave dialog from Cards and a nav link, Keep editing, Discard, Undo, Review, editor Escape, X, Cancel and Save, no bar for a viewer or with nothing changed, the bar clear of Add activity and the floating buttons at 390, 820 and 1440, page never wider than the screen, no page errors.

## Not checked
- N1 Marks in the grid are painted on by the mock. Typing in the grid in the prototype still behaves as today.
- N2 Times after the new row in the Table scenes are not shifted in the mock. The build retimes as the app does.
- N3 Real phone, phone keyboard up, pinch zoom at 50% and 200%, the largest and smallest text sizes.
- N4 Section heading rows (issue 255): rule stated, no fixture.
- N5 Screen reader wording. Contrast was not measured: all colours are the app's existing token pairs.
- N6 Whether Rock messages the person at a key role pick (K1).
- N7 The Classic look: captured in Rosemary only. Colours are tokens, so it follows.
