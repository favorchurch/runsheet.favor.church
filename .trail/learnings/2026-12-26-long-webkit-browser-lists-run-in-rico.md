---
title: "Long WebKit browser lists run in two parts, because a page load hangs near the end of one long list"
author: Rico
date: 2026-12-26
branch: land/255-sections-3
cost: { minutes: 2, tokens: 24944 }
id: l-fc38d6f5
scope: repo
status: active
src: agent
touches:
  - tests/sections-255-read/playwright.config.ts
  - tests/sections-255-timeline/playwright.config.ts
  - tests/integration/sections255/copyPaths.test.ts
  - src/server-actions/v3/plan/operations.ts
---

## Decided
Playwright runs its long WebKit lists in two projects, so the end of the list gets a fresh browser. The Classic and PDF checks and the Timeline heading checks both do this. Same tests, same timeout, no skip and no retry.

Why: in a long list in one WebKit browser, one page load sometimes never answers and the test ends at its 240 second limit. The same page loads alone every time. After the split, the PDF list had no hang in 5 full runs and the Timeline list none in 3 full runs plus Office's own check.

The cause is NOT proven. The split avoids the hang, it does not fix it.

In the code: `tests/sections-255-read/playwright.config.ts` (`webkit` and `webkit-pdf`) and `tests/sections-255-timeline/playwright.config.ts` (`webkit` and `webkit-second`). One shared expression in `grep` and `grepInvert` puts each test in exactly one project. Counts and dates are in issue 535, point 5.
The checks of a task that changes how a runsheet row is stored, copied, restored or undone include `tests/integration`, not only the tests beside the changed files.

Why: in the second part of section headings every task passed its own checks, and the full suite on the merged copy then failed. A restore refused a section value the app does not know, though it must go back exactly as Rock held it. The fix came after the reviews and needed a review of its own.

In the code: `tests/integration/sections255/copyPaths.test.ts` found it, the fault was in `saveFieldLocked` in `src/server-actions/v3/plan/operations.ts`, and commit 7ea49704 fixed it.

## Tried and ruled out
Blaming the page that hung: it passed 4 of 4 times alone, and the PDF pages had 0 hangs in 600 loads alone.
Blaming PDF pages in general: the Timeline list has none and hung too.
A retry or a longer timeout: it would hide the hang.
Leaving the integration tests to the final check on the merged copy: it finds the fault, but only after the reviews are done.

## Watch out
`--project=webkit` alone no longer runs every WebKit test. Name both projects.
Run a hung test alone before blaming the change, then stop if the full list hangs a second time.
Give one task per run the whole folder. It is slower than the unit tests, so not every task needs it.
