---
title: "Key roles lose their Rock link when a schedule is renamed, so Runsheet reads both date forms until services are found by Rock ID"
author: Rico
date: 2027-01-02
branch: docs/learnings-leftovers-1220
cost: { minutes: 50, tokens: 401564 }
id: l-5a59c755
scope: repo
status: active
src: agent
touches:
  - ".office/plans/8e0c62d0/PLAN.md"
  - package.json
  - ".scratch/8e0c62d0/followup.md"
  - ".scratch/8e0c62d0/review.md"
  - ".scratch/8e0c62d0/flaky.md"
  - ".scratch/8e0c62d0/continuity.md"
  - src/lib/rockServiceSchedule.ts
  - src/lib/runsheetEvents.ts
  - src/lib/runsheetDate.ts
  - src/server-actions/v3/services/createService.ts
---

## Decided
Key roles lost their Rock link because someone renamed the schedules in Rock and wrote the date as month/day instead of the full date. Runsheet finds a service by comparing names, so it now reads both forms. A date counts only when it is the runsheet's own day, and two matches stay unlinked, because a wrong match would save people to the wrong service.
Rico decided on 2 January 2027 that services should later be found by their Rock ID, with names only for display.

## Tried and ruled out
- Renaming the schedules back in Rock. Rico kept the names. With mixed date forms, Home and Services would also have listed each service twice until that list was fixed.
- Reading the roster with the Rock roster tool to see what the screen will show. It listed only people who said yes, so open requests were missing. The app shows everyone who was asked and has not declined.

## Watch out
- The same name comparison lives in several places. Check all of them when a name form changes.
- New service still looks for exactly the same title, so it can make a second runsheet after a rename.
- A schedule name with the date before the time does not link.

In the code:
- src/lib/rockServiceSchedule.ts, src/lib/runsheetEvents.ts, src/server-actions/v3/internal/awaitingEvents.ts (dayOf), splitTrailingMonthDay in src/lib/runsheetDate.ts
- src/server-actions/v3/services/createService.ts (runsheetExists)
- Shown on the roster: RequestedToAttend true and RSVP not 0. The tool is rock_roster viewRoster.
- Issues 764 and 768, PR 765.
