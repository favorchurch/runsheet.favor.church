---
title: Work that must go live on its own gets its own Office run
author: Rico
date: 2026-12-25
branch: land/255-sections
cost: { minutes: 1, tokens: 2806 }
id: l-cce540a8
scope: repo
status: active
src: agent
touches:
  - jest.workers.ts
  - tests/sections-255-read/pictures.pw.ts
---

## Decided
- Work that must go live on its own gets its own Office run. Office puts tasks linked by a dependency into one review lane and reviews that lane only when all its tasks are accepted, so a linked later task always holds back an earlier one.
- For screens where the difference sits below the first screen on a phone, let Office capture the full page, not only the visible part.

## Tried and ruled out
- One run with seven linked tasks, landing the first two early: the later five held back the review of the first two. The later five got their own run.
- Capturing only the visible part: at 390 px the "songs run over" state looked the same as the default state, so Office blocked the visual review although the page was right.

## Watch out
- Changing the capture setting after a task is accepted is a contract change, so it needs approval and may reopen the task's checks. Set it when writing the plan.
- Office accepts the production build only as its own check line. Joined to the test command, it is refused and holds the lane.

In the code: plan field "capture: full-page" in a task's visual block; run-level checks lines "pnpm run build" and "JEST_MAX_WORKERS=4 pnpm test"; "office inspect convergence" shows which tasks share a lane. The worker limit is read in `jest.workers.ts`; the whole-page pictures of this feature come from `tests/sections-255-read/pictures.pw.ts`. Issue #255.
