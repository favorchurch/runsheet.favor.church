---
title: "Classic look pictures need the look saved before the page loads, or they come out Green"
author: Rico
date: 2026-12-23
branch: docs/learnings-leftovers-1220
cost: { minutes: 184, tokens: 397274 }
id: l-e0ff4dbc
scope: repo
status: active
src: agent
touches:
  - ".scratch/runsheet-home-header-1223/issue.md"
  - ".office/plans/94da99a0/PLAN.md"
  - ".scratch/runsheet-home-header-1223/tools/shot.py"
  - ".scratch/runsheet-home-header-1223/after/src/v3/shell/fixtures/ZScratch.tsx"
  - ".scratch/runsheet-home-header-1223/after/src/v3/fixtures/registry.ts"
  - ".scratch/runsheet-home-header-1223/tools/nav.py"
  - ".scratch/runsheet-home-header-1223/pr-body.md"
  - ".scratch/runsheet-home-header-1223/tools/shot-classic.py"
  - ".scratch/runsheet-home-header-1223/pr-body2.md"
  - ".scratch/runsheet-home-header-1223/issue-tokens.md"
---

## Decided
Take Classic look pictures by saving the look on the device before the page loads. Then check the header colour before trusting the picture.
Wait for the offline strip to appear before taking an offline picture.

## Tried and ruled out
Setting the look on the page after it loads. The app puts the saved look back at once, so every "Classic" picture was really Green, with identical files.

## Watch out
Run the design token test on any V3 style change. It is not in the shell test folder, and it bans a raw 1px inside calc().
If another run lands first, the version number needs a new commit and another review round.

In the code: localStorage key runsheet.look.v1 = classic (src/v3/type-controls/look.ts); src/v3/ui/__tests__/tokens.test.ts; 1px in calc is written var(--s1) * 0.25; Office run 94da99a0, PR 456.
