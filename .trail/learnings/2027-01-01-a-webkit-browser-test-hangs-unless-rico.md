---
title: A WebKit browser test hangs unless each test has its own browser
author: Rico
date: 2027-01-01
branch: office/159366b8/T2
cost: { minutes: 23, tokens: 186813 }
id: l-2286c057
scope: repo
status: active
replaces: l-fc38d6f5
src: agent
touches:
  - tests/songs-669/browser.ts
  - tests/songs-669/songs.pw.ts
  - tests/songs-669/edit.pw.ts
  - tests/sections-255-read/playwright.config.ts
  - tests/sections-255-timeline/playwright.config.ts
---

## Decided
Every WebKit browser test gets a browser of its own. Without that, in a WebKit that has already served other tests, one page load sometimes never starts and the test ends at its time limit. The same load alone passes every time.

Why this and not a split of the list: a split only makes the list shorter, so the hang comes back as tests are added. One browser per test costs about a second each and has no list length to watch. The browser is closed in a `finally`, so a failed test leaves none behind to slow the next ones.

The cause is NOT proven. A trace of a hung load shows no request sent at all, so no page code had run. This avoids the hang, it does not fix it. Lists that were split into two projects earlier may stay so: they work, and a new list takes one browser per test.

Kept from the learning this replaces: the checks of a task that changes how a runsheet row is stored, copied, restored or undone include the integration tests, not only the tests beside the changed files. Why: every task of the second part of section headings passed its own checks and the full suite on the merged copy then failed, after the reviews.

In the code: the `context` fixture in `tests/songs-669/browser.ts`, used by `songs.pw.ts` and `edit.pw.ts`. The split lists are in `tests/sections-255-read/playwright.config.ts` (`webkit`, `webkit-pdf`) and `tests/sections-255-timeline/playwright.config.ts` (`webkit`, `webkit-second`). Counts and dates are in issue 535, point 5. The integration case is `tests/integration/sections255/copyPaths.test.ts`.

## Tried and ruled out
A new context per test in one shared browser: Playwright does that already, and it hangs.
Blaming the page that hung: it passes alone every time.
A retry or a longer timeout: it would hide the hang.

## Watch out
A new test file takes `test` from the shared fixture, not from Playwright, or its WebKit tests share one browser again.
In the two split lists `--project=webkit` alone does not run every WebKit test. Name both projects.
