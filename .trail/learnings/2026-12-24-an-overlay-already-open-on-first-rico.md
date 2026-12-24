---
title: An overlay already open on first load makes the page reload when a sheet over it closes
author: Rico
date: 2026-12-24
branch: office/f7e71e7f/T3
cost: { minutes: 66, tokens: 343609 }
id: l-73ea7aed
scope: repo
status: active
src: agent
touches:
  - src/v3/apply/__tests__/applyWorkspace.test.tsx
  - src/v3/apply/__tests__/controller.test.ts
  - src/v3/apply/controller.ts
  - src/v3/apply/list.ts
  - src/v3/apply/ApplySheet.tsx
  - src/v3/apply/__tests__/sheetFocus.test.tsx
  - src/v3/workspace/ConnectedWorkspace.tsx
  - tests/apply-308/apply.spec.ts
  - OFFICE_SELF_REVIEW.md
  - src/v3/apply/fixtures/screens.tsx
---

## Decided
A screen that starts with an overlay already open (the activity editor opened from a fixture or an activity link) has to open it one commit after mount. The fixture for the review editor does that.

## Tried and ruled out
Treating the failing focus check as a flaky dev server. It still reloaded about half the time on a warm server. The overlay pushed its history entry on the very first commit, before the app router had started marking entries, so going back to it after closing a sheet over it made the router reload the whole page.

## Watch out
The shared overlay history was left as it is. From reading the code, a hard load of a link that opens an activity's editor can do the same on the real route when a sheet is opened and closed over that editor. That was not tried on a signed-in page.

In the code: src/v3/ui/overlayHistory.ts (useOverlayHistory, ownState strips __NA), next/dist/client/components/app-router.js (onPopState reloads without __NA), src/v3/apply/fixtures/screens.tsx, guarded by src/v3/apply/__tests__/editorFixture.test.tsx.
