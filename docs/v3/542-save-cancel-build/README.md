# Runsheet 542: the built screens beside the stamped pictures

One sheet per scene and width, `<scene>-<width>.png`: stamped on the left, built on the right. All 84 sheets and the
26 pictures in `extras/` were looked at by the T8 executor (27 Dec). `cards/` and `table/` are the older sheets of
T5 and T6. `checks-chromium.json` and `checks-webkit.json` hold the 21 checks of the design on the built screens.

"same" means no difference seen by eye at this size. A spinner is caught at another angle in the Saving scenes.

| Scene | 390 | 820 | 1440 |
|---|---|---|---|
| t-rest | same | same | same |
| t-changed | D1, V3, V8 | D1, D4, V3, V8 | D1, D4, V8 |
| t-saving | D1, V3 | D1, D4, V3 | D1, D4, V9 |
| t-saved | D1, D3, V2, V3, P1 | D1, D3, V2, V3, P1 | D1, D3, V2, P1 |
| t-failed | D1, V3, V8 | D1, D4, V3, V8 | D1, D4, V8 |
| t-partly | D1, D3, D6, V3 | D1, D3, V3 | D1, D3, V8 |
| t-conflict | D1, V3, V8 | D1, D4, V3, V8 | D1, D4, V8 |
| t-review | D1, D5, V8 | D1, D4, D5, V6, V8 | D1, D4, D5, V6, V8 |
| t-leaving | D1, V8 | D1, D4, V6, V8 | D1, D4, V6, V8 |
| t-found | D5 | D5 | D5, V9 |
| t-offline | D1, V3, V8 | D1, D4, V3, V8 | D1, D4, V8 |
| t-live | D1, V3, V8 | D1, D2, D4, V3, V8 | D1, D4, V8 |
| t-roles | V3, V8 | D1, V3, V8 | D1, V8 |
| t-cancelled | V4, P1 | V4, P1 | V4, P1 |
| t-readonly | same | same | same |
| c-new | B3, B4, B5 | B3, B4, B5 | B3, B4, B5 |
| c-changed | B2, B4, B5 | B2, B4, B5 | B2, B4, B5 |
| c-saving | B2, B4, B5 | B2, B4, B5 | B2, B4, B5 |
| c-saved | same (the rows that move are off screen) | P4 | P4 |
| c-failed | B2, B4, B5 | B2, B4, B5 | B2, B4, B5 |
| c-partly | B2, B4, B5 | B2, B4, B5, P3 | B2, B4, B5, P3 |
| c-conflict | B2, B4, B5 | B2, B4, B5 | B2, B4, B5, C1 |
| c-leaving | B2, B4, B5 | B2, B4, B5 | B2, B4, B5 |
| c-found | D5 | D5 | D5 |
| c-live | B2, B4, B5 | B2, B4, B5 | B2, B4, B5 |
| c-cancelled | V4, P2 | V4, P2 | V4, P2 |
| c-reorder | B1 | B1 | B1 |
| c-readonly | same | same | same |

## The notes that explain the differences

From the stamp (STAMP.md "Corrections") and T5 (pull request 550):
- **B1** Reordering: the header chip says the moves are not saved, and "Reordering" is not cut off.
- **B2** The "Starts, ends" line follows the duration in the draft.
- **B3** A new activity has no "Changed" tags.
- **B4** People and Songs keep their add controls.
- **B5** "min" in the duration box and the line "For seconds, type 4:30."
- **C1** c-conflict: the header chip reads "1 to review" (stamped "2 not saved"). Decided by rico-mode main, not by Rico.

From T6's note `T6-executor-table-picture-differences.md` (run evidence, T6). It was written about the Table. Where a
Cards scene names it (V4, D5), the built part is the same one.
- **D1** Times of the rows after a move or a new row are recalculated; the mock did not shift them.
- **D2** Live at 820: the "Rows above were planned for earlier" line is in view.
- **D3** Saved and partly: the built screen shows what was stored.
- **D4** A new row shows a dash under People.
- **D5** Review starts with nothing picked and Save off. The found-draft dialog has focus on Continue.
- **D6** Under 480 the bar hides its second half.
- **V2** The "Saved" bar is 61 high (stamped 56).
- **V3** Under 900 with a bar, the View and Aa buttons stand 5px higher.
- **V4** The discard toast under 900 is the app's own full-width toast, Undo at its right end; Undo is white and
  underlined where the stamp's is teal (also at 1440). This covers the wider "Changes to MC2 discarded" toast at 390.
- **V6** Behind a dialog the bar is dimmed with the page.
- **V8** In draft scenes the header Undo is on.
- **V9** "Add activity" is off while nothing can be changed.

## Decided by the orchestrator (not by Rico; goes to main with these pictures)

- **P1 accepted.** The header Undo is on in t-saved and t-cancelled, where there is no draft. Undo after a Save or a
  Cancel is what the design allows.
- **P2 accepted.** c-cancelled has a focus ring round the MC2 row (at 390 only its edge shows above the tab bar).
  Condition: the ring is `:focus-visible` and focus goes back to the row on purpose. Both hold: the editor's close
  handler calls `rowRefs.current.get(...)?.focus()` (`src/v3/workspace/ServiceWorkspace.tsx:2140`), and the only ring
  rule for the row header is `.v3 .v3-act-h:focus-visible` (`src/v3/styles/v3.css:760`). The scene has no pointer
  press before it, so the browser shows the ring.
- **P3 accepted.** c-partly: the row behind the editor reads the stored title "MC2 and offering" (stamped "MC2"), as
  D3 says for the Table.
- **P4 accepted.** c-saved: the rows after MC2 start a minute earlier, following the saved 4 min, as D1 says for the
  Table.
- **P5 not part of 542.** Section headings in the Table draw as plain rows with "0 min". They belong to 255 T5,
  which lands after 542.
- **P6 accepted for the editor.** The editor's text stays the same size at the smallest and largest setting. main does
  the same: the size setting changes "the timeline list and the grid body" only (`type-controls.css`), and
  `editor.css` on origin/main does not use `var(--tc)` at all. The condition was "only if main does the same"; see
  Findings for the Save bar, where main has nothing to compare.
- **P7 accepted.** At 1440 the smallest zoom is 71%, where the whole table fits, not 50%. main does the same:
  `src/v3/bulk/zoom/` is identical to origin/main.

## Left as stamped, decided by main

- In the Duration cell the note reads "Paolo saved 6", cut off.
- There is a gap under the amber panel.
- The editor reads "Not saved yet." while it saves.
- c-reorder: MC1 stands where the stamped picture has it.
- At 390 a dot stands before the key roles line.

With a pick waiting, a press on Save sends nothing and goes to the pick (`ActivityEditor.tsx:115`).

## Added after the stamp

Where the browser gives no storage, or the last write of the draft to the device did not work, an offline draft is
only in the page. The bar then reads "6 changes · offline, keep this page open", at every width, and the editor head
"Offline. Keep this page open." (main's words). Everywhere else the stamped words stand.

## For the review (extras/review-*)

The states the stamped pictures do not have, each at 1440, 390, 820 and 360 (`tests/save-cancel-542/review-scenes.ts`):
a conflict with Review closed, the changed and the reordering editor, the deleted row in view, the editor over Compare
and its leaving question, Review scrolled to its end with nothing and with everything picked, an empty title and a bad
duration after Save in the editor and in the Table, the bars with "128 changes" at the largest text, and the new bar and
editor head.

All 52 were looked at (27 Dec). In the Table the words of a refusal show on the cell Save goes to, the first one; the
other refused cell shows its value in red with the mark. At 360 and 390 "128 changes" keeps its one-line second halves
hidden, as stamped, and "keep this page open" is drawn on two lines. The compare scenes are of the 13 December service,
which is running, so its header says Live.

## Findings

- **F-A** The Table's Save bar keeps one text size at the smallest and largest setting, while the table and its foot
  change. main has no Save bar, so there is nothing to compare it with. No note names it.

## The other looks (extras/)

| Pictures | What was seen |
|---|---|
| zoom-200 (390, 1440) | The table at 200% with Activity pinned; the bar and the foot keep their size. |
| zoom-50 (390, 1440) | 50% at 390, every column; 71% at 1440 (P7). |
| section-heading-draft (390, 1440) | The changed heading is marked and the bar says 1 change. Headings draw as plain rows (P5). |
| smallest-text, largest-text (t-changed, c-changed, c-new) | The list and the table change size. The editor (P6) and the Save bar (F-A) do not. |
| classic (t-changed, t-leaving, c-changed, c-new) | The same layout in the Classic colours. |
| update-unkept (390, 1440) | The update message where the draft is not on the device: "Save your changes before you reload." |
| table-duration-invalid (390, 1440) | A bad duration as the first refusal: its words fit the narrow column. |

## Sideways scroll

28 scenes at 360, 390, 820 and 1440 in Chromium and WebKit: 223 of 224 passed, none scrolled sideways. The one failure
was a WebKit `page.goto` that timed out after 180s (t-failed at 1440), so no width was read in that run. Alone it
passed 5 of 5. Cause unknown.
