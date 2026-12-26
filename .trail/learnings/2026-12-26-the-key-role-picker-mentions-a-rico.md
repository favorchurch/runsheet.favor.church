---
title: The key role picker mentions a message only if Rock really sends one when a person is picked
author: Rico
date: 2026-12-26
branch: docs/learnings-leftovers-1220
cost: { minutes: 25, tokens: 816910 }
id: l-eb836d13
scope: repo
status: active
src: agent
touches:
  - ".scratch/542/answer-to-255.md"
  - ".scratch/542/PLAN.md"
  - ".scratch/542/continuity.md"
  - ".scratch/542/OFFICE-PLAN.md"
  - ".office/plans/fdbd9c93/PLAN.md"
  - src/server-actions/rockSyncRosterRole.ts
  - src/v3/offline/OfflineWorkspace.tsx
  - src/v3/offline/draft.ts
---

## Decided
The key role picker mentions a message to the person only if Rock really sends one at the pick. Decided by rico-mode main on 2026-12-26 for Save and Cancel (issue 542), not by Rico. A check on preview must show what a pick really sends before that release.
Key roles still save at once with Undo, outside the shared Save. That part is Rico's choice.

## Tried and ruled out
Always showing a line that the person may get a message: it may not be true at the pick.
A hard rule that no message may ever be sent: the build would stop on something Rock controls.
Writing "no message is sent" in the plan as a fact: plan review blocked it, because reading our app does not prove what Rock does.

## Watch out
The person is added as already confirmed, so they are not asked. Text that says they are "asked the usual way" is wrong.
Rock's public source sends nothing in this call. A custom workflow on our own server was not checked.
Ministry Teams has a reminder set for 2 days before the service, so the person may still get that one. Whether the reminder job is on was not checked: the Rock tool refuses to read jobs and workflow triggers.

In the code:
- src/server-actions/rockSyncRosterRole.ts calls PUT /Attendances/ScheduledPersonAddConfirmed
- Rock source: Rock.Rest/Controllers/AttendancesController.partial.cs (ScheduledPersonAddPending, then ScheduledPersonConfirm), Attendance.SaveHook.cs (workflows only on attended or declined)
- Rock group type 23 Ministry Teams: scheduleReminderEmailOffsetDays 2
