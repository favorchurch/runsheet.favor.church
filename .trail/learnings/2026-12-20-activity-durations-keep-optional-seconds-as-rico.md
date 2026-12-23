---
title: Activity durations keep optional seconds as six-decimal minutes and are compared to the second
author: Rico
date: 2026-12-20
branch: feat/duration-seconds
id: l-bbef3b32
scope: repo
status: active
src: agent
touches:
  - src/lib/v3/plan/duration.ts
  - src/v3/sync/values.ts
  - src/lib/v3/plan/fields.ts
---

## Decided
Activity durations take optional seconds ("3:17"). They are stored in Rock's DURATION attribute as minutes. Whole minutes stay "3", as before. Seconds are stored as minutes with exactly six decimals ("3.283333"). The client save check accepts only that exact form. Typed "4.5" or "3.17" would otherwise be saved as decimal minutes (4:30, 3:10) when the person meant minutes:seconds. Duration values are compared by whole seconds, because the classic editor writes "3.283333333333333" for the same 3:17. Clock times are added up from exact seconds and only rounded for display (30 s or more rounds up).

## Tried and ruled out
- Storing String(seconds/60). The save engine checked stored values with the typed-text parser, so it rejected "45.5" and the duration never changed.
- Comparing durations as String(Number(x)). Classic and V3 values of the same duration then read as a change or a conflict.
- The number pad for the duration boxes. iOS and Gboard number pads have no ":". The boxes use inputMode text, pending Rico's call.

## Watch out
- In fixture-gallery captures, wait about 3 s after load before typing. A Playwright fill before hydration left "3:1746" in the box, which looked like a bug but wasn't.
- The 2 earlier jest failures were the new tests themselves (6-digit precision on a 6-decimal value, and a row-name regex that expected "N min"). They were not flaky.

In the code:
- src/lib/v3/plan/duration.ts: parseDurationText, durationToStored, isStoredDuration, formatDuration, roundToMinute.
- src/v3/sync/values.ts validateLocalField uses isStoredDuration. src/lib/v3/plan/fields.ts normalizeFieldValue('duration') compares Math.round(num*60).
- planModel and overlay load DURATION through durationToStored. PR 366, issue 355.
