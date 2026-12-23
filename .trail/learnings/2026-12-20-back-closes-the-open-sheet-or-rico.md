---
title: "Back closes the open sheet or editor first, and Roster tabs live in the address"
author: Rico
date: 2026-12-20
branch: fix/nav-overlays-342
id: l-9a3b8320
scope: repo
status: active
src: agent
touches:
  - src/v3/actions/ServiceActions.tsx
  - src/v3/events/EventEntries.tsx
  - src/v3/home/homeReturn.ts
  - src/v3/roster/RosterScreen.tsx
  - src/v3/roster/__tests__/leaderViews.test.tsx
  - src/v3/roster/leader/edit/EditSheet.tsx
  - src/v3/roster/leader/edit/__tests__/editorRules.test.tsx
  - src/v3/roster/leader/edit/__tests__/leaderEditing.test.tsx
  - src/v3/services/NewServiceSheet.tsx
  - src/v3/services/ServicesScreen.tsx
---

## Decided
An open overlay (the activity editor, every ui/Dialog sheet, the Roster leader edit sheet) is one history entry at the same address (issue 342, F3 and F4). The phone's or browser's Back closes the top overlay, and the page and view under it stay as they were. Close, Done, Escape and the scrim close the overlay and then step back over its entry silently, so the next Back leaves the page as before.
A control inside an overlay that navigates to another page calls leavingWithOverlay() first. The overlay's entry then stays behind and is never popped, which would undo the navigation. Back later steps over the leftover entry by itself.
Roster's leader tab goes into the address as ?tab=team|member, with campus, team, start and person beside it (issue 358). A tab switch pushes one entry, and a pick inside a tab only rewrites the current entry.
The header back arrow goes back one step when the page it points to is the page this tab just came from (F5). Otherwise it follows its link.

## Tried and ruled out
Leaving the overlay's entry in place on a UI close (no history.back()): every closed sheet left a dead Back step behind it.

## Watch out
Popstate handlers that restore state from the address (compare return, the view param, Home's scroll return, Roster tabs) must ignore a Back that only closed an overlay. Check isOverlayStep(). The overlay module registers its listener at import, so it runs before component listeners. Home's module-level listener may run first, so it also listens for the overlay-step event.
jsdom keeps the address between tests in a file. Test files for screens that write the address (Roster) need a beforeEach that resets it to a plain path, or later tests open on a leftover tab.

In the code:
- src/v3/ui/overlayHistory.ts (useOverlayHistory, leavingWithOverlay, isOverlayStep)
- src/v3/roster/leader/rosterParam.ts, src/v3/shell/navTrail.ts
