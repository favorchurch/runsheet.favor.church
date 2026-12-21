---
title: "Runsheet prod deploys itself on every merge, so land a moved run with a rebase first"
author: Rico
date: 2026-12-20
branch: docs/learning-286-autodeploy
cost: { minutes: 40, tokens: 2066 }
id: l-37c0ba5c
scope: repo
status: active
replaces: l-a2a8f2fd
src: agent
---

## Decided
When Rico authorizes merge end to end for a Runsheet Office run, start it with end state merge. Office posts "REVIEW: APPROVED head <sha>" and merges each task PR pinned to that head. runsheet.favor.church has no manual prod deploy step: the Vercel Git integration deploys prod on every merge to main. Take the runsheet deploy lock before the first merge, read the new deployment back (vercel ls --prod --scope favor-church, then vercel inspect), and release the lock naming the deployment id and the rollback. Used for #286 Global (run cf38e6a4), which went live as dpl_GxVtPHqLuipCbDsS2kHawC1Nd2c6.
This replaces the earlier note that the orchestrator deploys prod by hand with the Vercel CLI. That was wrong.

## Tried and ruled out
- Running office land on a run whose base main had moved. It merged the first two task PRs, then refused the third with a merge conflict, leaving a half-landed run. The third task had to be composed by hand on main, reviewed again on the new head, merged as its own PR (#378), and closed with office close --landed-externally.
- vercel ls runsheet-favor-church. It returns project_not_found. Use the team scope instead.

## Watch out
Run office land --rebase before office land whenever main has moved since integration. Each merge deploys prod immediately, so a land that stops halfway leaves prod with only part of the run.

In the code:
- office land --rebase, then office land
- vercel ls --prod --scope favor-church; vercel inspect <deployment> --scope favor-church
- rollback: vercel promote <previous prod deployment> --scope favor-church, or revert the merge commits on main
