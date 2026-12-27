# Add and convert: section headings in Cards (runsheet 255)

Every scene of the "Add and convert" list in [R1's scene list](../../255-sections/studio/app/scenes.json), as `/dev/v3/S255-*`
with made-up rows.

Pictures: Chromium, 2026-12-27, taken with `tests/sections-255-edit/pictures.pw.ts` (its header says how).

- `before-*`: main `23487955` with only the fixture files laid over it.
- `after-*`: `b989cb02`.

| Scene | Fixture | Sizes | Before picture |
|---|---|---|---|
| Before: a runsheet of today | S255-before | desktop, 390 | yes |
| More menu on an activity | S255-row-menu | desktop, 390, 820 | yes |
| More menu on a section | S255-heading-menu | desktop, 390, 820 | yes |
| Convert to section | S255-convert | desktop, 390, 820 | none |
| The issue's example, 5 and 10 min | S255-convert-example | desktop, 390 | none |
| Convert, songs run over | S255-convert-over | desktop, 390 | none |
| Convert with no set time, later rows move | S255-convert-none | desktop, 390 | none |
| Convert a row with no songs under it | S255-convert-plain | desktop, 390 | none |
| Convert, no next section | S255-convert-long | desktop, 390 | none |
| Section timing, ends at | S255-timing | desktop, 390, 820 | none |
| Section timing, length | S255-timing-length | desktop, 390 | none |
| Section timing, none | S255-timing-none | desktop, 390 | none |
| Section timing, end before the start | S255-timing-bad | desktop, 390 | none |
| Edit section | S255-editor | desktop, 390, 820 | yes |
| Delete a section | S255-delete | desktop, 390 | yes |

The scenes with no before picture open the section sheet, which the base does not have.

## Where the screens differ from R1's renders

- R1 predates Save and Cancel: its editor saves as you type and its sheet has no Save state. These follow
  [Save and Cancel](../SAVE-AND-CANCEL.md).
- Condition 1 of the stamp: a row with no songs under it opens on "Ends at" its own end, with the next heading ticked.
  With songs under the row, an end nobody typed follows the next section's box, as in R1.
- Condition 4 of the stamp: focus is on the selected timing option.
- The sheet has a Cancel before its Save or Done (rule M2), where R1 draws one button and no Cancel. The summary
  line sits above the two buttons at every width.
