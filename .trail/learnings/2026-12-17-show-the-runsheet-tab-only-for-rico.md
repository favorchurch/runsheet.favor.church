---
title: "Show the Runsheet tab only for an open service, live from its own window, and prove the nav with per-width captures against one composite reference"
author: Rico
date: 2026-12-17
branch: fix/remove-runsheet-bottom-tab-1217
cost: { minutes: 1, tokens: 1929 }
id: l-9e8434f3
scope: repo
status: active
replaces: l-6022408f
src: agent
touches:
  - src/v3/shell/liveNavigation.ts
  - src/v3/shell/useLiveNavigation.ts
  - src/v3/shell/AppShell.tsx
  - src/v3/shell/shell.css
---

## Decided
The fourth Runsheet tab shows only for a selected, non-template service, and its live look (soft orange, play icon, dot, name "Runsheet, service is live") comes only from that service's own window being running. The old auto-discovered "Live Runsheet" shortcut with no service open is gone (Gold Stamped R2, #267).
The fixture gallery can now show every tab state: the N267 fixtures render the shell with a static mocked scope (services, upcoming, live, ended, plus collapsed rail).
For Office visual review of navigation, give one composite reference image that covers every surface (phone bar states, phone screens, expanded rail, collapsed rail) and have the executor capture each required width itself, side by side with the stamped render.

## Tried and ruled out
A single phone-only reference (states.png): the visual reviewer returned INVALID_COMPARISON because nothing showed the desktop rail.
Relying on Office's own capture for widths: it only captures its desktop and mobile viewports, so 320, 768, 844 landscape, 900 and the collapsed rail need executor captures.

## Watch out
Next's dev indicator (the black N badge) covers the Home tab in dev captures. Hide it in the capture script with injected CSS nextjs-portal{display:none}, not in app code.
Each repair session must re-capture screenshots for its own HEAD; reviewers reject proof from an earlier revision.
Preview cannot show the live state: all preview services are dated before 2026-10-18, so live proof is fixtures plus fake-timer tests unless someone edits schedules.

In the code:
- fixtures: src/v3/fixtures/gallery/n267/, ids N267-services, N267-upcoming, N267-live, N267-ended, N267-upcoming-collapsed, N267-live-collapsed
- capture: V3_FIXTURE_GALLERY=1 pnpm dev, Playwright viewport-only
- composite reference: magick -append of prototype renders states.png, phones.png, rails.png, mini-live.png (use -font with a real path or caption fails)
- src/v3/shell/liveNavigation.ts, src/v3/shell/useLiveNavigation.ts, src/v3/shell/AppShell.tsx, src/v3/shell/shell.css
