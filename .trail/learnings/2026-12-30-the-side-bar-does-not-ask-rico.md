---
title: The side bar does not ask the server again when a page is newer than it; only a refused page asks
author: Rico
date: 2026-12-30
branch: fix/back-other-person-647
cost: { minutes: 86, tokens: 984574 }
id: l-6f5ed27e
scope: repo
status: active
src: agent
touches:
  - src/v3/offline/__tests__/deviceTurn.test.tsx
  - src/v3/offline/__tests__/savedCopies.test.ts
  - src/v3/shell/AppShell.tsx
  - src/v3/shell/__tests__/rosterCount.test.tsx
  - src/lib/runsheetChannelAccess.test.ts
  - src/lib/runsheetChannelAccess.ts
  - src/lib/v3/templates/model.ts
  - src/lib/v3/templates/testing/fakeRock.ts
  - src/server-actions/v3/templates/templateActions.test.ts
  - src/server-actions/v3/templates/templateActions.ts
---

## Decided
When a page is read under other access than the layout, the shell does not ask the server for the layout again by itself. Only a refused page asks, once. The side bar can then keep the earlier name until the next layout read, but only when the browser refuses storage. With storage, the device change ends the page.

## Tried and ruled out
- The shell asking for the layout as soon as an accepted page is newer than it: ten existing tests say such a page asks for nothing, and after Back the refused page asks as well, so there were two questions.
- Only hiding the name, without asking: the same condition holds when one person's own access changes, so the side bar would stay on "Signing in" with no Account button and no Sign out.

## Watch out
Marking a takeover without a sign-out while the device store is stuck needs a mark per person in localStorage. That was left out as not small.

In the code: `src/v3/shell/AppShell.tsx` (`access.layoutRefused`), `src/v3/arrival/home/useSavedCopy.ts` (`useRefusedRead`), tests in `src/v3/arrival/runsheet/__tests__/tapFromHome.test.tsx`. Issue 647, findings F2 and F3 of review 4.
