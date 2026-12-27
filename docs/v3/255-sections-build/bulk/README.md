# Section headings in the Table (runsheet 255)

The Table with section headings, from the fixtures `/dev/v3/S255-bulk*`. All names and data in the pictures are made up.

Pictures: Chromium, 2026-12-27, taken with `tests/sections-255-bulk/pictures.pw.ts`.

- `before-*`: main `23487955` with the same made-up data, only fixture and spec files laid over it. It has no section
  headings, so they show there as ordinary rows, and the bar counts them as activities.
- `after-*`: `73963ddc`. `1f514e03`, the commit after it, changes one test file only.

| State | Fixture | Sizes | What it shows after |
|---|---|---|---|
| A runsheet with sections | S255-bulk | desktop, 390, 820 | Heading rows on the sunk ground under an ink rule, bold title, no start time, set time under Duration. The bar says Add row |
| Songs run over | S255-bulk-over | desktop, 390 | "3 min over" under Fast Songs' set time |
| Read only | S255-bulk-viewer | desktop, 390, 820 | Headings as plain text, no Add row |
| Cell menu on an activity | S255-bulk-menu | desktop, 390 | Insert section above and Convert to section, on a runsheet with no headings yet |
| After Save and Undo of a conversion | S255-bulk-undo | desktop, 390 | Fast Songs is an activity of 15 min again, its songs 0 min, "1 change not saved". The added heading is struck through; at 390 it is below the fold |

The state after Undo has no before picture: it does not exist on main.

## Taking them again

After, on this branch:

    SECTIONS_SHOTS=after pnpm exec playwright test -c tests/sections-255-bulk/playwright.config.ts pictures --project=chromium

Before: in a checkout of `23487955`, lay these over it from this branch, then run the same command with
`SECTIONS_SHOTS=before` and `SECTIONS_SHOTS_DIR` set to this folder's absolute path.

- `tests/sections-255-bulk/`
- `src/v3/sections/bulk/fixtures.ts` and `screens.tsx`
- `src/v3/sections/sheet/fixtures.ts` and `AfterRouter.tsx`
- `src/v3/live-edit/fixtures/screens.tsx`
- in `src/v3/fixtures/registry.ts`, only the lines that register `sectionSheetFixtures` and `sectionTableFixtures`

The before pictures here were taken with the bulk fixtures as of `398a229f`, before the after-Undo scene was added.
