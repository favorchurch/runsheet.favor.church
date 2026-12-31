---
title: "The day's service tabs are for the Table only, and Cards keeps the compare control"
author: Rico
date: 2026-12-31
branch: fix/cards-compare-670
cost: { minutes: 123, tokens: 1106890 }
id: l-7bbcc175
scope: repo
status: active
replaces: l-6a89987c
src: agent
touches:
  - docs/v3/251-song-key-build/read/after-cards-1440.png
  - docs/v3/251-song-key-build/read/after-cards-390.png
  - docs/v3/251-song-key-build/read/after-editor-1440.png
  - docs/v3/251-song-key-build/read/after-editor-390.png
  - docs/v3/251-song-key-build/read/after-table-1440.png
  - docs/v3/251-song-key-build/read/after-table-390.png
  - docs/v3/251-song-key-build/read/before-cards-1440.png
  - docs/v3/251-song-key-build/read/before-cards-390.png
  - docs/v3/251-song-key-build/read/before-editor-1440.png
  - docs/v3/251-song-key-build/read/before-editor-390.png
---

## Decided
Rico (2026-12-31, evening): the tabs of the day's services are for the Table only. Cards keeps the compare control "10AM with [4PM]" in that place, and pressing 4PM opens Compare. Compare is in the "..." menu in the Table only, so each view has one way in.
Everything else about switching stays: unsaved changes wait in their own service, switching asks nothing, and the app shell asks about a service that is not on screen. The two top bars are dark green at every width.

## Tried and ruled out
- The same tabs in Cards too: it was live for an hour and Rico asked for the compare control back.
- Not loading services ahead from an open service, as decided on 2026-12-16. That was when every cell edit was a save. One Save now covers all changes, so the Table reads the other services of the day ahead.

## Watch out
- Cards has no tab to carry the unsaved mark of another service. The leave question names that service, so it must stay in the app shell.
- Compare opened from the Table keeps the tabs. After a reload of that address it has the Cards control, because the address names only Compare.
- A sheet that closes and starts a new view in the same moment races with the browser's Back: say first that the person is leaving through it.
- The tabs can be on screen before the day's list is read, so a test must wait for the "..." menu before it chooses Compare.

In the code:
- src/v3/live-edit/WorkspaceBar.tsx (toggles or tabs by layout), tabs and menuCompare in src/v3/workspace/ServiceWorkspace.tsx, src/v3/actions/CompareToggles.tsx
- src/v3/draft/kept.ts, src/v3/draft/leave/guard.ts, src/v3/shell/AppShell.tsx; issue #670, PR #679
