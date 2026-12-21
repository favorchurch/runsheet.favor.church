---
title: "Display-time fixtures hardcode the formatted text, so a time-style change must update them and be checked in a screenshot"
author: Rico
date: 2026-12-20
branch: fix/359-house-style-times
cost: { minutes: 67, tokens: 200259 }
id: l-fd0e044d
scope: repo
status: active
src: agent
touches:
  - src/v3/home/homeDayFixtures.tsx
  - src/lib/v3/home/nextServiceDay.test.ts
  - src/lib/v3/home/nextServiceDay.ts
  - src/v3/batch/__tests__/batchSheet.test.tsx
  - src/v3/batch/__tests__/model.test.ts
  - src/v3/home/__tests__/HomeScreen.test.tsx
  - src/v3/home/__tests__/gestureFixtures.test.tsx
  - src/v3/home/__tests__/loadHome.test.ts
  - src/v3/home/__tests__/loadHomeDay.test.ts
  - src/v3/roster/__tests__/RosterScreen.test.tsx
---

## Decided
When a display formatter changes (here service times to house style, 9AM), also update the fixture pages that hardcode the already formatted text, then check a screenshot. Tests passing is not enough.

## Tried and ruled out
Trusting the green jest run: the Home day fixture builds its cards with literal "10 AM" strings and never calls the formatter, so the first screenshot still showed the old style while every test passed.

## Watch out
A blanket regex over expected test strings also hits activity and rundown times (10:46 AM), which keep the old style on purpose. Restore those by hand after the rewrite.

In the code:
- src/v3/home/homeDayFixtures.tsx card(...) labels
- formatter: serviceTimeLabel in src/lib/v3/home/nextServiceDay.ts
