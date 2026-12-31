---
title: "Browser tests must let the editor's focus check run before selecting with the keyboard"
author: Rico
date: 2026-12-31
branch: office/93f4d29a/T1
cost: { minutes: 15, tokens: 204696 }
id: l-b192f7a4
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/words/s671WordsIndex.tsx
  - src/v3/bulk/words/s671WordsScreens.tsx
  - tests/table-words-671/words.pw.ts
  - ".scratch/671-a7/probe.mjs"
---

## Decided
A browser test that types into a freshly opened text cell and then selects with the keyboard must first let the editor finish its own look at the selection: queue a 20ms timer in the page after the editor has focus and await it.

## Tried and ruled out
Waiting two animation frames for the editor's delayed focus call: it still failed. Blaming the small formatting bar: the selection was already gone in the editor's own state, so the bar was right to stay away. A person cannot hit it: none lost with 30ms between keys, also on a slowed CPU.

## Watch out
The failure reads as a missing toolbar or a selection that is empty or one letter long, only in Chromium and only some of the time. ProseMirror checks the selection 20ms after focus and writes its own back over one it has not read yet. Keys sent with no pause hold that timer back until after Shift+Left.

In the code: afterFocusCheck in tests/table-words-671/words.pw.ts; the focus handler in prosemirror-view.
