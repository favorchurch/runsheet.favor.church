---
title: "Font names in browser checks are lowercase, and cells are polled after Undo"
author: Rico
date: 2026-12-31
branch: office/380cc7bc/T3
cost: { minutes: 1, tokens: 3777 }
id: l-e101c0f2
scope: repo
status: active
src: agent
touches:
  - tests/table-select-671/select.pw.ts
  - src/v3/styles/fonts.ts
---

## Decided
A browser check that reads which font an element is drawn in matches the family name without regard to case. A check of what a table cell reads right after Undo is polled.

## Tried and ruled out
Expecting the capitalised font name failed with the style in place: the local font loader names the family after the constant that declares it, which is lowercase here. Reading the cells once after the Save bar went away failed about half the time in Chromium, also without the change under test, and never in WebKit.

## Watch out
The Save bar going away does not mean the open title box has been redrawn.

In the code: src/v3/styles/fonts.ts declares `inter`, so the computed family starts with `inter`. The journey test is in tests/table-select-671/select.pw.ts and polls `holds()` after Ctrl or Cmd+Z.
