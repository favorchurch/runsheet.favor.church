---
title: "Saves reach the workspace by two routes, so anything that watches saves has to wrap both"
author: Rico
date: 2026-12-24
branch: office/f7e71e7f/T3
cost: { minutes: 158, tokens: 880992 }
id: l-822b9fe2
scope: repo
status: active
src: agent
touches:
  - src/v3/apply/__tests__/applyWiring.test.tsx
  - src/v3/apply/__tests__/applyWorkspace.test.tsx
  - src/v3/apply/__tests__/list.test.ts
  - src/v3/apply/__tests__/reviewList.test.ts
  - src/v3/apply/__tests__/reviewSheet.test.ts
  - src/v3/apply/controller.ts
  - src/v3/apply/list.ts
  - tests/apply-308/playwright.config.ts
  - src/v3/apply/ApplyLine.tsx
  - src/v3/apply/ApplySheet.tsx
---

## Decided
The "apply to the other services" list is collected by wrapping the save and activity calls the workspace hands down, not by hooking each view. That keeps version history, copy rows, key roles and co-editors' changes off the list without any check for them.

## Watch out
There are two separate sets of those calls. A signed-in person runs on the offline-capable workspace, which takes its save, activity actions and reconnect batch from the offline server bindings. Without an identity the workspace's own save and actions are used. A test that renders without an identity passes while signed-in people get nothing, and the reverse. Wrap both and test both.

In jsdom, role queries over the whole service workspace take seconds each and push tests past their timeout. Query the DOM directly there.

In the code: src/v3/workspace/ConnectedWorkspace.tsx (apply.wrapSave, apply.wrapActions, apply.wrapServer), src/v3/apply/__tests__/applyWiring.test.tsx.
