---
title: "An early prep start stays on the event's own day, and only a later clock is the evening before"
author: Rico
date: 2026-12-28
branch: feat/543-prep-start
id: l-9a5a12f0
scope: repo
status: active
replaces: l-1a95e4d7
src: agent
touches:
  - src/lib/v3/prep/model.ts
  - src/v3/actions/server/duplicateService.ts
  - src/v3/runsheet-tab/schedule.ts
---

## Decided
Prep start and live state are counted from the midnight that begins the event's date, so prep on the evening before is negative and a late finish is past 1440. A stored prep clock at or before the event's clock is on the event's own day, whatever the gap. Only a later clock can be the evening before, up to 12 hours back; further back it counts as after the event. The new sheet stores at most 12 hours. The plan's rows stay clock times of the event's date, and the workspace clock is moved onto that scale instead.

## Tried and ruled out
- Reading every clock more than 12 hours before the event as after it: ruled out, because the classic editor can store an all-day set up, and such a service then read as live on the next morning instead of its own day.
- Changing only how the phase is computed: ruled out, because a reader that lists services by one calendar date never loads a service that crosses midnight. Candidate lists include the neighbouring days.

## Watch out
Any new caller that builds a window from plan rows must pass it through the prep window helper before asking for the phase, or prep on the evening before reads as not started. A copy to another event time can have no clock that says the same distance: it then starts 1 hour before.

In the code: src/lib/v3/prep/model.ts (isPrepAllowed, prepDayOffset, prepWindow, planClock), copiedStart in src/v3/actions/server/duplicateService.ts, servicesNear in src/v3/runsheet-tab/schedule.ts.
