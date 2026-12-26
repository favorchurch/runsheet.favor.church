# Table: Save and Cancel (runsheet 542)

`table.pw.ts` drives the fixture scenes at /dev/v3/S542-t-* and records every request.
`pnpm exec playwright test -c tests/save-cancel-542-table/playwright.config.ts`

Set `SHOTS=1` to also write the built screens beside the stamped pictures into docs/v3/542-save-cancel-build/table/
(the stamped pictures are read from `STAMPED`, the folder holding `<scene>-<width>.png`).

## Differences from the acceptance text

- **Fill and duplicate.** The first acceptance line names both. The Table has neither control, on main or in the
  stamped design, and gets none. Duplicate is in Cards, where it makes a draft row. So no Table test does either.
- **Delete asks nothing.** With Save and Cancel on, a row deleted in the Table is struck through at once, with no
  question, and its menu item reads "Delete activity" without dots. Decided by rico-mode main, not by Rico. Nothing
  is stored until Save, and Restore, Undo and Cancel each bring the row back. Cards keep their question, and with
  the switch off the Table keeps it too.

## Switch off, against main

`pixels.pw.ts` compares the Table with the switch off against main. It runs only with `PIXELS_DIR` set; see the file.
