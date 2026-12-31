---
title: "Switching between services of a day keeps each draft alive, and the app shell asks about the ones not on screen"
author: Rico
date: 2026-12-31
branch: feat/service-tabs-670
cost: { minutes: 29, tokens: 206370 }
id: l-6a89987c
scope: repo
status: active
src: agent
touches:
  - src/v3/service-day/ServiceTabs.tsx
  - src/v3/service-day/__tests__/ServiceTabs.test.tsx
  - src/v3/service-day/__tests__/kept.test.tsx
  - src/v3/shell/AppShell.tsx
  - src/v3/workspace/ServiceWorkspace.tsx
  - src/v3/workspace/__tests__/inlineCompare.test.tsx
  - src/v3/workspace/cardsDraft/useCardsDraft.tsx
  - tests/save-cancel-542/leave.pw.ts
  - src/v3/actions/CompareSheet.tsx
---

## Decided
Rico (2026-12-31): editors switch between the services of a day, they do not compare them. The day's services are tabs in the toolbar, in Cards and the Table. Unsaved changes stay in their own service and its tab is marked; switching asks nothing. Compare moved to the "..." menu.
The draft itself is kept alive through a switch, not the screen. It already held the changes, the Undo and a running Save outside React, so keeping it was enough. The question about a service that is not on screen is drawn by the app shell, because the next page may fail to load and would leave nobody to ask.
Rico (2026-12-31): the two top bars are dark green on desktop too, as on the phone.

## Tried and ruled out
- Relying on the copy of the draft on the device: coming back would ask "Continue or Discard" each time and lose the Undo.
- Not loading services ahead from an open service, as decided on 2026-12-16. That was when every cell edit was a save. One Save now covers all changes, so the other services of the day are read ahead again, a few seconds after a change.
- Drawing the question from the open runsheet: it is not there on an error or loading screen.

## Watch out
- A sheet that closes and starts a new view in the same moment races with the browser's Back. The sheet must first say that the person is leaving through it, or Back lands on the wrong step.
- Not yet checked in a browser or reviewed when this was written. Loading ahead does not run in the development server, so its speed can only be judged on a built app.
- Slow Table tests failed by timeout while the Mac was overloaded, and passed with two workers.

In the code:
- src/v3/draft/kept.ts, src/v3/draft/leave/guard.ts (keeps, kept), src/v3/service-day/, src/v3/shell/AppShell.tsx
- leavingWithOverlay() before compare.apply() in src/v3/workspace/ServiceWorkspace.tsx
- preload in src/v3/service-day/ServiceTabs.tsx; issue #670, PR #679
