---
title: "Count a runsheet’s prep and live window from the event date’s midnight, moving it a day in one place only"
author: Rico
date: 2026-12-28
branch: office/ab794304/T3
cost: { minutes: 1, tokens: 1178 }
id: l-1a95e4d7
scope: repo
status: active
src: agent
touches:
  - src/lib/v3/prep/model.ts
  - src/v3/runsheet-tab/schedule.ts
---

## Decided
Prep start and live state are counted from the midnight that begins the event's date, so prep on the evening before is negative and a late finish is past 1440. A stored prep clock is the last such time up to 12 hours before the event; further before counts as after it. The plan's rows stay clock times of the event's date, and the workspace clock is moved onto that scale instead.

## Tried and ruled out
Changing only how the phase is computed: rejected, because a reader that lists services by one calendar date never loads a service that crosses midnight. Candidate lists include the neighbouring days.

## Watch out
Any new caller that builds a window from plan rows must pass it through the prep window helper before asking for the phase, or prep on the evening before reads as not started. The name's event time has to reach the client with the schedule.

In the code: src/lib/v3/prep/model.ts (prepWindow, planClock, prepDayOffset), servicesNear in src/v3/runsheet-tab/schedule.ts, eventMinutes on ServiceSchedule.
