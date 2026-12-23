---
title: Page fades must reach through the offline wrapper so the service header stays put
author: Rico
date: 2026-12-22
branch: office/cf60d756/T4
cost: { minutes: 12, tokens: 212571 }
id: l-9e91091d
scope: repo
status: active
src: agent
touches:
  - src/v3/shell/__tests__/pageTransition.test.tsx
  - src/v3/shell/shell.css
  - src/v3/shell/pageTransition.ts
  - src/v3/shell/__tests__/staticBars.test.ts
  - ".scratch/T4/measure.js"
  - src/v3/offline/OfflineWorkspace.tsx
---

## Decided
The service page is the offline workspace's wrapper, then the motion wrapper, then the workspace. The page fade has to name that whole chain, in both the stylesheet and the script that marks the incoming body. Both look through the wrappers and fade only what sits under the header and bars. Strips, sheets and toasts inside the wrapper stay still.

## Tried and ruled out
Only excluding the offline wrapper from the leave rule: the header stays, but the content stops fading too.

## Watch out
Tests that hand-build the workspace directly under main passed while the live header faded. Render the real offline workspace inside the app shell. In the browser, check effective opacity up the ancestor chain: the header's own computed opacity stayed 1 the whole time it was invisible.

In the code: src/v3/shell/shell.css (fade rules), src/v3/shell/pageTransition.ts (pageBodyElements), src/v3/offline/OfflineWorkspace.tsx (.v3-off-ws).
