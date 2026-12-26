# Cards: Save and Cancel (runsheet 542)

`cards.pw.ts` drives the fixture scenes at /dev/v3/S542-c-* and records every request.
`pnpm exec playwright test -c tests/save-cancel-542-cards/playwright.config.ts`

Set `SHOTS=1` to also write the built screens beside the stamped pictures into docs/v3/542-save-cancel-build/cards/
(the stamped pictures are read from `STAMPED`, the folder holding `<scene>-<width>.png`).
