---
title: "Opened services show a fourth Runsheet tab, and the fixture gallery cannot screenshot it"
author: Rico
date: 2026-12-17
branch: fix/remove-runsheet-bottom-tab-1217
cost: { minutes: 14, tokens: 48669 }
id: l-6022408f
scope: repo
status: active
src: agent
touches:
  - src/v3/runsheet-tab/__tests__/route.test.tsx
  - src/v3/shell/AppShell.tsx
  - src/v3/shell/__tests__/liveNavVisibility.test.tsx
  - src/app/dev/v3/shot/page.tsx
  - src/app/dev/v3/shot/ShotClient.tsx
  - ".scratch/runsheet-remove-bottom-tab-1217/shot2.mjs"
  - ".scratch/runsheet-remove-bottom-tab-1217/pr.md"
  - ".scratch/runsheet-remove-bottom-tab-1217/review-brief3.md"
  - src/v3/shell/ShellContext.tsx
---

## Decided
The bottom bar has three tabs by default. A fourth "Runsheet" tab shows only while a service is open. Leaving the opened service removes its selected-service shortcut, but while a service is running the shell can still show an automatically discovered live shortcut on other routes, so the fourth tab does not always hide when the person leaves an opened service (Rico, 2026-12-17). It reuses the contextual shortcut from the live navigation work instead of a new tab, labelled Runsheet for an opened service and Live Runsheet for a running service found on its own.

## Tried and ruled out
A permanent Runsheet tab: Rico removed it because it duplicated the way into a runsheet from Services and Home.

## Watch out
The fixture gallery cannot show the fourth tab, because no fixture sets the shell's live-nav scope, and its AppShell does not pass a readLiveNav reader. Without that reader, useLiveNavigation returns null, so setting the scope alone cannot produce the screenshot. For before/after screenshots, use a throwaway dev page that sets the scope, passes a readLiveNav reader to AppShell, and calls history.pushState to the service path so the current-tab marker lines up. Delete the page before committing.

In the code: src/v3/shell/AppShell.tsx (NavLinks, selected), useShellLiveNavScope in src/v3/shell/ShellContext.tsx.
