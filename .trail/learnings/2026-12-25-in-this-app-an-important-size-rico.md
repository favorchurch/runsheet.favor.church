---
title: "In this app an important size class cannot override another, so give each state one size"
author: Rico
date: 2026-12-25
branch: office/723cb11b/T9
cost: { minutes: 9, tokens: 224381 }
id: l-e1fe9de8
scope: repo
status: active
src: agent
touches:
  - src/components/runsheet/RunsheetCompareView.tsx
  - src/components/runsheet/RunsheetTableEditor.tsx
  - src/lib/v3/sections/field/cli.ts
  - scripts/v3-section-field.ts
  - src/components/runsheet/__tests__/sections255.diffCompare.test.tsx
  - src/lib/v3/sections/field/cli.test.ts
  - src/components/runsheet/__tests__/sections255.classic.test.tsx
  - tests/sections-255-read/read.pw.ts
  - tests/sections-255-read/pictures.pw.ts
  - tailwind.config.js
---

## Decided
A runsheet heading's card title gets only the larger size class, never the activity's size plus an override.

## Tried and ruled out
Adding an important modifier on top of the normal size looked right in the markup and passed review, but on screen the heading title stayed the same size as an activity title.

## Watch out
The app marks every utility as important, so an important modifier adds nothing and whichever class comes later in the stylesheet wins. Pick one class per state instead of layering overrides. A class assertion in a unit test does not show this; compare computed sizes in a browser.

In the code: tailwind.config.js sets important: true. Classic phone cards are in RunsheetTableEditor.tsx (the card h4). The browser check is in tests/sections-255-read/read.pw.ts.
