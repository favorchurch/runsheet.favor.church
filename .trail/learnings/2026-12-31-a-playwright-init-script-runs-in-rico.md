---
title: "A Playwright init script runs in the page: pass its values in as arguments"
author: Rico
date: 2026-12-31
branch: office/93f4d29a/T2
cost: { minutes: 11, tokens: 268780 }
id: l-0019e634
scope: repo
status: active
src: agent
touches:
  - tests/table-words-671/toolsize.pw.ts
  - src/v3/bulk/words/words.css
  - ".scratch/671-toolsize/parse-check.cjs"
  - ".scratch/671-toolsize/fixed-run.txt"
  - ".scratch/671-toolsize/run1-spec-error.txt"
  - ".scratch/671-toolsize/mutation-run.txt"
  - ".scratch/671-toolsize/jest-touched.txt"
---

## Decided
- A spec passes the storage key and the value to `page.addInitScript` as its argument object, never as a constant of the spec file.

## Tried and ruled out
- Reading a module constant inside the init script: the page threw "Can't find variable" before the first assertion, so every text-size test failed at once and no size was measured.

## Watch out
- The init function is serialised into the page. Only its arguments and the page's own globals exist there.

In the code: tests/table-words-671/toolsize.pw.ts, the `addInitScript` call before the text-size tests.
