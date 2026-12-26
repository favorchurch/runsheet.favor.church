# Table: Save and Cancel (runsheet 542)

`table.pw.ts` drives the fixture scenes at /dev/v3/S542-t-* and records every request.
`pnpm exec playwright test -c tests/save-cancel-542-table/playwright.config.ts`

Set `SHOTS=1` to also write the built screens beside the stamped pictures into docs/v3/542-save-cancel-build/table/
(the stamped pictures are read from `STAMPED`, the folder holding `<scene>-<width>.png`).

`pixels.pw.ts` compares the Table with the switch off against main. It runs only with `PIXELS_DIR` set; see the file.
