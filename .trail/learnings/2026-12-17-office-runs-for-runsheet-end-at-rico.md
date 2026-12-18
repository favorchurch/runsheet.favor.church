---
title: Office runs for Runsheet end at ask and the orchestrator does the preview push by hand
author: Rico
date: 2026-12-17
branch: fix/remove-runsheet-bottom-tab-1217
cost: { minutes: 39, tokens: 159473 }
id: l-c84367bf
scope: repo
status: active
src: agent
touches:
  - src/v3/shell/__tests__/liveNavVisibility.test.tsx
  - src/v3/shell/__tests__/navigationFixtures.test.tsx
  - src/v3/shell/__tests__/pageTransition.test.tsx
  - package.json
  - src/v3/fixtures/gallery/D16.tsx
  - src/v3/live-edit/fixtures/screens.tsx
  - src/v3/shell/AppShell.tsx
  - src/v3/shell/__tests__/AppShell.test.tsx
  - src/v3/shell/__tests__/destinations.test.ts
  - src/v3/roster/roster.css
---

## Decided
Office runs for Runsheet use end state `ask`. After review, the orchestrator merges the reviewed candidate into the `preview` branch with a normal push and verifies it. Office itself does not deploy preview. Rico picked this on 2026-12-17 for #264.
When a later UI task builds on an earlier one in an Office plan, give it its own folder (its components, its CSS file and its tests) and name the single file of the earlier task it is allowed to edit to wire itself in. The earlier task creates that file as a no-op hook point and stays out of the later task's folder. Plan review approved this for #264 on 2026-12-17.

## Tried and ruled out
Office `preview` end state with a hand-written deploy command: Office finds no preview deploy command for this repo, and a merge-and-push script run by the runtime against `preview` (which holds preview-only commits) is riskier than doing it by hand.
Letting both tasks claim the same screen folder and the shared roster stylesheet: plan review blocked it, because only the fixture registry has a shared-file merge rule, so ownership of the stylesheet was unresolved when the work is combined.

## Watch out
`office start` refuses a checkout whose branch has commits missing from origin/main ("unsafe-run-base"). Start with `--base origin/main`.

In the code:
- office land --detect: only reports secret-scan.yml
- office start ... --base origin/main --end-state ask
- verify: vercel inspect preview.runsheet.favor.church --scope favor-church
The plan-level changes that move file ownership need `office amend plan --contract`; a plain amend is refused. Each one restarts plan review.

- #264 split: T3 owns src/v3/roster/leader/ and src/v3/roster/roster.css; T4 owns src/v3/roster/leader/edit/ (edit.css, __tests__/) plus src/v3/roster/leader/LeaderWorkspace.tsx
- shared: src/v3/fixtures/registry.ts, src/v3/services/__tests__/fixtureRegistry.test.ts
