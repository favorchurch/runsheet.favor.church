# Timeline and Template pictures (runsheet 255, T4a)

Made-up data, Chromium, taken on 2026-12-26 with `tests/sections-255-timeline/pictures.pw.ts`.

- `before-*`: a checkout of `c487a5a8` with the test folder and fixture files of `de2315d4` laid over it.
- `after-*`: `de2315d4`, but for the six below.
- `after-S255-live`, `after-S255-live-hidden` and `after-S255-reorder`, desktop and 390, are of `0445bbdd`, taken on
  2026-12-27: the button reads "Add row", and the reorder bar has Cancel and Save since 2.12.0. The other `after-*`
  pictures came out byte-equal on `0445bbdd`.
- Sizes: 1440x900 and 390x844. With sections, view-only and Lighting are also at 820x1180.
- The plain Timelines (`S255-before`, `R6-P01`, `R6-P04`, `R6-P12`, `R6-P17`, `R422-global-timeline`) are
  byte-equal before and after, at both sizes.

## Differences from R1

- Lighting view, desktop: a section heading shows its note line (Lighting: ...). R1's desktop picture leaves it out, its phone picture has it. Difference accepted by rico-mode main, 2026-12-26.

Following main rather than the renders:

- The view buttons are named Cards and Table.
- The second bar has Undo and Redo, and scrolls sideways on a phone, so 4PM sits partly off screen at 390.
- The green is main's (Rosemary).
- Key role names carry initials.

## Browser test note

In both of Office's checks of `e6716dcc`, one WebKit page load hung in the same test, "at 1440 > S255-lighting
does not scroll sideways": `page.goto` timed out after 240 s. It hangs in the long list in one browser and never
alone: run by itself, that test passed at all four widths.

The cause is NOT proven. `tests/sections-255-timeline/playwright.config.ts` now runs WebKit in two projects, so
the end of the list gets a fresh browser: `webkit` (the 360, 390 and 820 groups, 45 tests) and `webkit-second`
(the 1440 group, the tests without a width and the picture tests, 55 tests, of which the 37 picture tests are
skipped in WebKit). The split avoids the hang. It does not solve it.
