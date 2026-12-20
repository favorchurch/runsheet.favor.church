---
title: "Back closes the open sheet or editor first, steps taken while one is open drop its mark, and Roster tabs live in the address"
author: Rico
date: 2026-12-20
branch: docs/nav-overlay-learning-376
id: l-2627b066
scope: repo
status: active
replaces: l-9a3b8320
src: agent
touches:
  - src/v3/ui/overlayHistory.ts
  - src/v3/roster/leader/rosterParam.ts
  - src/v3/shell/navTrail.ts
  - src/v3/actions/ServiceActions.tsx
  - src/v3/actions/__tests__/components.test.tsx
---

## Decided
An open overlay (the activity editor, every ui/Dialog sheet, the Roster leader edit sheet) is one history entry at the same address (issue 342, F3 and F4). The phone's or browser's Back closes the top overlay, and the page and view under it stay as they were. Close, Done, Escape and the scrim close the overlay and then step back over its entry silently, so the next Back leaves the page as before.
A control inside an overlay that navigates to another page calls leavingWithOverlay() first. The overlay's entry then stays behind and is never popped, which would undo the navigation. Back later steps over the leftover entry by itself.
Roster's leader tab goes into the address as ?view=team|member, the same key as the Open Runsheet link's /roster?view=team from #372, with campus, team, start and person beside it (issue 358). A tab switch pushes one entry, and a pick inside a tab only rewrites the current entry.
The header back arrow goes back one step when the page it points to is the page this tab just came from (F5). Otherwise it follows its link.
A control that closes a sheet and then moves to another page marks the move first with leavingWithOverlay(), so the sheet keeps its history entry instead of stepping back over it. Without it, the sheet's close steps back over its history entry while the new page is still loading. Next.js 15 treats that Back as a restore and drops the pending push, so the action succeeds but the person stays on the old page. Review of PR 376 caught it on Duplicate.

## Tried and ruled out
Leaving the overlay's entry in place on a UI close (no history.back()): every closed sheet left a dead Back step behind it.
Relying on timing: the silent step back runs about 0 ms after the close, which is always before a router.push that has to fetch the new page.

## Watch out
Popstate handlers that restore state from the address (compare return, the view param, Home's scroll return, Roster tabs) must ignore a Back that only closed an overlay. Check isOverlayStep(). The overlay module registers its listener at import, so it runs before component listeners. Home's module-level listener may run first, so it also listens for the overlay-step event.
jsdom keeps the address between tests in a file. Test files for screens that write the address (Roster) need a beforeEach that resets it to a plain path, or later tests open on a leftover tab.

In the code:
- src/v3/ui/overlayHistory.ts (useOverlayHistory, leavingWithOverlay, isOverlayStep)
- src/v3/roster/leader/rosterParam.ts, src/v3/shell/navTrail.ts
A new sheet button that navigates needs leavingWithOverlay() and a test asserting that history.back() is not called after the move. The PR 376 review found the missing Duplicate case only by reading Next's app router.

- next/dist/client/components/app-router-instance.js about lines 131-134: a popstate during a pending navigation discards it
- src/v3/actions/ServiceActions.tsx leave(); test in src/v3/actions/__tests__/components.test.tsx


## Watch out: other features' history steps
- Any feature that pushes a history entry while an overlay is open must push the state without the overlay's mark. Use withoutOverlay(). If the mark is copied onto the new entry, closing the overlay steps back over the new entry and undoes it. That is how the editor's close undid a view switch.
- A feature that turns the overlay's own entry into a place to come back to must call releaseOverlayEntry() first. Leaving compare does this. Without it, Back treats the entry as left over and steps past it.

In the code: src/v3/ui/overlayHistory.ts (withoutOverlay, releaseOverlayEntry), used by useViewParam.ts, rosterParam.ts and compareReturn.ts.
