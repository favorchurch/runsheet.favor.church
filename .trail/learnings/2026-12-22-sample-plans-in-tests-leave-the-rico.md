---
title: "Sample plans in tests leave the stored activity title out, so title comparisons can pass by accident"
author: Rico
date: 2026-12-22
branch: office/e381d352/T1
cost: { minutes: 1, tokens: 1895 }
id: l-733314a4
scope: repo
status: active
src: agent
touches:
  - src/v3/workspace/fixtures/data.ts
  - src/lib/v3/plan/planModel.ts
  - src/v3/workspace/ServiceWorkspace.tsx
---

## Decided
A test that depends on two activities having the same or different stored titles has to put the stored title among each activity's fields itself, because a plan from Rock always has it there and the sample plan used by tests does not.

## Tried and ruled out
Renaming one sample activity to share another's title looked like it covered the guard that compares titles, and the test passed with the guard next to it removed: the comparison was between a title and nothing.

## Watch out
A test that passes with its guard removed may be reading a value the sample data never sets.

In the code: fixturePlan in src/v3/workspace/fixtures/data.ts leaves fields.ACTIVITYTITLE unset; toPlanActivity in src/lib/v3/plan/planModel.ts sets it; keepRemoved in src/v3/workspace/ServiceWorkspace.tsx compares it.
