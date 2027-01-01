---
title: "Table paste waits for the browser's own paste event, longest on Mac, so one key press never pastes twice"
author: Rico
date: 2026-12-31
branch: office/380cc7bc/T3
cost: { minutes: 43, tokens: 663003 }
id: l-a96882c6
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/block/__tests__/grid.test.tsx
  - src/v3/bulk/paste/plan.ts
  - src/v3/bulk/paste/__tests__/grid.test.tsx
  - src/v3/sections/bulk/__tests__/tableSections.test.tsx
  - src/v3/bulk/BulkGrid.tsx
  - src/v3/bulk/block/__tests__/read.test.ts
  - src/v3/bulk/block/read.ts
  - src/v3/bulk/paste/__tests__/plan.test.ts
  - src/v3/bulk/paste/__tests__/source.test.ts
  - src/v3/bulk/paste/source.ts
---

## Decided
A real Ctrl or Cmd+V on a selected table cell is left to the browser's own paste event, which carries both clipboard forms without a permission prompt. A clipboard read is only the stand-in for a browser that raises no event. It waits longer for Cmd than for Ctrl, is dropped once the event comes, and does not wait at all for a key a script made.

## Tried and ruled out
- A 0 ms stand-in for every key: on macOS the paste comes through the browser's menu after the key event, so the read can win and one press pastes twice, or pastes an older copy. Neither jsdom nor Playwright shows it, since both deliver the paste at once.
- A 0 ms stand-in in Jest: act() does not reliably wait for a timer, so tests that expect the result straight after the key become flaky.

## Watch out
- The last block copied here is module state so that it outlives a switch of service. A test file that copies and pastes has to reset it between tests.
- Found from the code and browser sources, not on a real Mac keyboard: check Cmd+V in real Chrome and Safari.

In the code: pasteKeyWait, PASTE_EVENT_MS and forgetCopy in src/v3/bulk/paste/source.ts; the key and paste handlers in src/v3/bulk/BulkGrid.tsx.
