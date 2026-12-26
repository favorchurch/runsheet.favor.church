# Handoff: Save and Cancel for new activities and edits (#542)

Design R1 is GOLD STAMPED, 2026-12-26 10:13 Manila, by rico-mode main in marathon mode. This is main's stamp, not Rico's own. Target: commit 829c98f0 on branch `design/542-save-cancel` (local branch in the worktree `runsheet.favor.church-wt-542`, not pushed), content hash 806e1fec90fc, base origin/main 897896f2. Folder `docs/v3/542-save-cancel`: read DESIGN.md first, then STAMP.md. Pictures are in `evidence/shots`, named `<scene>-<width>.png`, 28 scenes at 390, 820 and 1440. How to run the prototype is in PROVENANCE.md.

Rico's ask, 2026-12-26: "Runsheet: new activities shouldn't save immediately. There should be a save / cancel . Also edits should be like that." For the Table view: "One save for all and make sure to capture when things aren't saved and they try to exit."

## Not stamped: Key roles (K1)
Whether key roles keep saving at once, outside the shared Save, is open with Rico. Do not build or word anything about Key roles until main sends his answer. Ignore DESIGN.md section K1, the Key roles row of its table, the `t-roles` pictures and item 9 of its text list until then. Read-only check to do meanwhile: does Rock message the person when a key role is picked.

## What to build
The rule: nothing typed, picked, dragged or deleted in a runsheet reaches the server before Save. Until then it is a draft on the device and nobody else sees it. DESIGN.md sections D1 to D8 and the table "Draft or stored at once" are the target.

1. D1 New activity (Cards): Add, Add above, Add below and Duplicate open the editor on a draft row that is not on the server. Save creates it with everything typed in one step. Cancel leaves nothing.
2. D2 Activity editor, in Cards and over Compare: Cancel and Save in place of Done, "Changed" beside changed fields, the row behind keeps the stored values until Save.
3. D3 Table: one draft and one bar with the count, Cancel and Save. Marks on changed cells and on new, moved and deleted rows. Excel keys kept, and Escape in an open cell now drops what was typed.
4. D4 Saving, saved, failed, partly failed and offline, for the bar and for the editor.
5. D5 One leave dialog for every way out, the browser's warning on close or reload, and the draft kept on the device and offered again.
6. D6 Someone else saved the same cell: both values shown, Review in place of Save, nothing overwritten without a pick.
7. Reordering in Cards: its bar gets Cancel and Save in place of Done, and moves are a draft until Save.
8. The text changes in DESIGN.md "Text that says saving is automatic", items 1 to 8 and 10.

## Corrections from the stamp (the pictures differ here, build these)
- B1 Reordering: while there are moves the header chip says they are not saved (`c-reorder` shows "Saved"), and the word "Reordering" is never cut off at 390.
- B2 The line "Starts 9:38 AM, ends 9:43 AM" under Duration follows the draft's duration (`c-changed` shows 4 min with the old end time).
- B3 A new activity has no "Changed" tags (`c-new` shows two). Its title line "Draft. Others see it after you save." is enough. Tags stay for edits of an existing activity.
- B4 People and Songs keep "Add person" and "Add song" in the editor, also when empty (`c-new` shows the labels only, a side effect of the fixture).

## Exact sizes and looks
All colours are existing tokens. The mock styles are in `studio/app/prototype.css`, the bar and dialogs in `studio/app/Layer.tsx`, the editor and reorder bar changes in `mock.patch`.
- Bar: full width of the table frame. Height 56 under 900, 48 from 900. Padding 8 by 12, gap 8. Background `--surface`, top border 1px `--rule-2`, shadow 0 -6px 16px at 10% ink. Left: the app's orange dot, the count in bold, then muted text. Right: Cancel (outline button), Save (primary button).
- Bar place: under 900 directly above the tab bar, and the text and eye buttons move up by the bar's height. From 900 on top of the pinned table foot. The grid's scroll area ends at the bar's top, so no row hides under it (the mock lays the bar over the grid).
- Bar tones: failed and partly failed use `--bad-soft` with a `--bad` top border. To review and offline use `--warn-soft` with a `--warn` top border. Each has an icon and words.
- Under 480 the muted second half of the bar text is hidden: "6 changes", "1 to review", "Could not save".
- Changed cell: fill `--accent-soft`, corner mark 10px in `--accent` at the top right. To review: `--warn-soft`, 2px inset `--warn`, line "Paolo saved 6 min" at 11px bold. Not saved: `--bad-soft`, 2px inset `--bad`, line "Not saved".
- New and moved rows: fill `--accent-soft`, 3px inset left edge `--accent`, a tag in the Activity cell. Deleted row: fill `--sunk`, muted, struck through, tag "Deleted · Restore".
- Tag: 11px, line-height 16, padding 0 6, 1px border `--accent-text`, radius 4, text `--accent-text` on `--surface`, the first word bold.
- Draft row in Cards: 2px dashed `--accent` edge and the tag "Draft not saved".
- Editor foot: Cancel then Save, right-aligned from 600, two equal buttons under 600. A failure note sits directly above the foot.
- Dialogs: the app's `Dialog`, size "sheet". Toasts: the app's `Toast` with an Undo action, 10 seconds.

## Copy
- Editor: "New activity", "Draft. Others see it after you save.", "Not saved yet.", "Changed", "Cancel", "Save", "Saving", "Try again", "Could not save. Your changes are still here.", "Duration is not saved. The title is saved." (names the fields), "Offline. Kept on this device."
- Bar: "6 changes not saved", "Saving 6 changes", "Saved", "Could not save · 6 changes are still here", "1 not saved · 5 saved", "1 to review · 6 changes not saved", "6 changes · offline, kept on this device". Buttons: "Cancel", "Save", "Try again", "Review".
- Header chip: "6 not saved", "Draft not saved", "Saving", "1 to review", "1 not saved", "Saved · 9:47 AM".
- Row tags: "New", "Moved up 1" (or "Moved down 2"), "Deleted · Restore", "Draft not saved". Cell lines: "Not saved", "Paolo saved 6 min".
- Table foot: "Same plan as Cards. Nothing is stored until you save."
- Leave dialog: "Save 6 changes?" or "Save changes to MC2?", "They are not stored yet, and nobody else sees them." (editor: "2 changes are not stored yet, and nobody else sees them."), "Keep editing", "Discard", "Save".
- Draft found: "Pick up your unsaved changes?", "6 changes to this runsheet from 9:41AM today were not saved." (editor: "2 changes to MC2 from 9:41AM today were not saved."), "They are kept on this device only. Nobody else sees them until you save.", "Discard", "Continue".
- Review: "1 change to review", "Paolo Reyes saved a cell that you also changed. Choose which one stays.", "MC1 · Duration", "Yours, not saved", "Paolo Reyes, saved 9:44AM", "Back", "Save 6 changes".
- Editor conflict: "Paolo Reyes saved Duration while you were editing. Yours is not saved.", "Paolo's: 6 min · Yours: 4 min", "Keep mine", "Use Paolo's".
- Toasts: "Changes to MC2 discarded", "6 changes discarded", action "Undo".
Names, numbers and times are fixture content. The structure and wording are the target.

## Must hold (from main's build brief)
- Nothing reaches the server before Save, tested by watching the requests, in Cards, Table, reordering and the editor over Compare.
- One Save is one version in Version history and one "Apply to the day's other services" offer. A partly failed or repeated Save never stores a thing twice or loses typed text.
- Every way out in D5 is tested. The kept draft is per person, per runsheet, per device.
- Someone else's saved change is never overwritten without a pick.
- The Roster page, viewers and the Live mark are unchanged.
- A half state, with some edits on a screen saved at once and some not, never goes live.

## Found while designing, for the engineers
- H1 The `/runsheet` tab route passes no identity today, so it has no device draft. The draft on the device must work on both routes.
- H2 `createDraftSync` in `src/v3/offline/draftSync.ts` already implements the field-save interface without sending anything.
- H3 Undo and redo today write to the server at each step. In the Table they must step through the draft only.
- H4 Reordering today saves each one-place step as it happens.
- H5 The offline strips and "Restore unsaved changes" banner in `src/v3/offline/OfflineWorkspace.tsx` are replaced by the bar and the draft dialog.
- H6 Section headings (issue 255) follow the same rule: a heading is a row. Agree shared files and order with that build.
Architecture, data, tests and performance are the engineers' choice within the repo's rules.

## Acceptance
Match the pictures at 390, 820 and 1440 for every scene, with B1 to B4 applied and without the Key roles scene. The 21 checks in `evidence/checks.json` describe the behaviour to reproduce. If something cannot be matched, or a real conflict with the design appears, stop that part and bring it back to main before changing the target. Final design acceptance of the built screens is a separate step, and so are merge and deploy.

Not checked in the design, to check in the build: a real phone and its keyboard, pinch zoom at 50% and 200%, smallest and largest text, section heading rows, a screen reader, measured contrast, the Classic look.

Outside the app: tutorial lines T1 to T3 in DESIGN.md change once the build is live.
