---
title: "Hide swipe buttons at rest using a moved marker, and check the prod alias after a hand deploy"
author: Rico
date: 2026-12-20
branch: docs/learnings-leftovers-1220
cost: { minutes: 27, tokens: 126033 }
id: l-d8c53d63
scope: repo
status: active
src: agent
touches:
  - src/v3/workspace/__tests__/inlineCompare.test.tsx
  - src/v3/workspace/ActivityItem.tsx
  - src/v3/workspace/workspace.css
---

## Decided
Swipe action buttons are hidden at rest and shown when the row is open or off rest. The row gets a data-moved marker from paint() while it is translated, because data-swipe is only set on release and would hide the buttons mid-drag.

## Tried and ruled out
Hiding with only :not([data-swipe]) as the issue proposed: buttons would vanish during the drag.

## Watch out
A hand CLI prod deploy right after merging can be overwritten seconds later by the git-integration deploy of a newer main commit (it happened on 377: another pane merged just before). After deploying, check which deployment the production alias points to and whether its commit contains yours (git merge-base --is-ancestor). A fresh ego-browser profile is signed out of prod, so prod screenshots need a sign-in first.

In the code: src/v3/workspace/ActivityItem.tsx (paint), src/v3/workspace/workspace.css (.v3-ws-item:not([data-swipe], [data-moved]) .v3-ws-act), vercel api /v13/deployments/<id> shows alias and gitSource.
