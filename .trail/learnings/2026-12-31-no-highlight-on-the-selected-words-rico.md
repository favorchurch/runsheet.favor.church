---
title: No highlight on the selected words while the link field is open
author: Rico
date: 2026-12-31
branch: office/93f4d29a/X1
cost: { minutes: 28, tokens: 113456 }
id: l-f771df5c
scope: repo
status: active
src: agent
touches:
  - tests/table-words-671/phone.pw.ts
  - src/v3/bulk/words/s671PhoneIndex.tsx
  - src/v3/bulk/words/s671PhoneScreens.tsx
  - ".scratch/671-X1/pr-body.md"
  - ".scratch/671-X1/u14/playwright.config.ts"
  - ".scratch/671-X1/u14/u14.pw.ts"
---

## Decided
While the link field is open, the words that were selected are not highlighted. Attach link stays pressed and the tools stay where they are. This matches the stamped design pictures at desktop and phone width.

## Tried and ruled out
Treating the missing highlight as a fault and painting it back: that is a design change and needs the owner's stamp.

## Watch out
A picture review can read this as the tools and the selection disagreeing. Compare with the stamped link pictures first.

In the code: single/1440-10-link and single/390-10-link from the table selection design; useSelectedWords keeps the tools up while the link field has focus.
