---
title: "Runsheet honors Rock's EXDATE period exclusions, shipped off main rather than stacked on the one-off-event PR"
author: Rico
date: 2026-12-18
branch: office/6e5464a3/T1
id: l-c4460e55
scope: repo
status: active
src: agent
touches:
  - src/lib/scheduleOccurrences.ts
  - src/lib/v3/roster/leader/scheduleDates.ts
---

## Decided
Runsheet's schedule expander honors EXDATE in every form Rock writes, shipped off main instead of stacked on the unmerged one-off-event PR (#150). Rock's schedule builder writes exclusions as periods (`20270120/P1D`, multi-day `P7D`/`P1W`). A period or plain date drops whole days. A bare date-time drops only a matching start. Exclusions apply after RRULE expansion, so an excluded date still counts toward COUNT (RFC 5545).

## Tried and ruled out
Stacking on #150, which already handled plain EXDATE: #285 would then wait on that larger PR. The fix is written as a superset of #150's hunk, so whichever merges second drops its copy on rebase.

## Watch out
The roster has its own `excludedDates` parser. It reads periods the same way but treats a bare date-time as the whole day. Keep the two in step or merge them later.

In the code: src/lib/scheduleOccurrences.ts (readExclusions, exdatePeriodDays), src/lib/v3/roster/leader/scheduleDates.ts (excludedDates). Fixture: Rock schedule 1117, Jan 18-21 2027 with Jan 20 excluded, gives Jan 18, 19 and 21.
