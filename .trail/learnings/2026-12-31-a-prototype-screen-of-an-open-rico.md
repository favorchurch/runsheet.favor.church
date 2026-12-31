---
title: A prototype screen of an open service must select its service so the Runsheet tab shows
author: Rico
date: 2026-12-31
branch: design/669-song-manager
cost: { minutes: 161, tokens: 810899 }
id: l-adc8d390
scope: repo
status: active
src: agent
touches:
  - gold-stamp/DESIGN.md
  - gold-stamp/HANDOFF.md
  - gold-stamp/MANIFEST.sha256
  - gold-stamp/PROVENANCE.md
  - gold-stamp/RECEIPT.md
  - gold-stamp/evidence/checks-webkit.json
  - gold-stamp/evidence/checks.json
  - gold-stamp/evidence/desktop-around--service-live.png
  - gold-stamp/evidence/desktop-around--service.png
  - gold-stamp/evidence/desktop-in-a-service-existing-screens--song-sheet-of-an-archived-song.png
---

## Decided
A Gold Stamp prototype that shows an open service must let that screen name its service to the shell, the way the real service route does. Then the app's own rule shows: five tabs under 900 with Runsheet last and marked, the soft orange live tab while that service runs, and Runsheet marked in the desktop rail. The missing tab was caught by hand on the Songs prototype (issue 669) after the stamp, and the correction changed the stamped hash, so it needed a second yes from the approver.

## Tried and ruled out
Rendering the app's ready-made service fixture as it is: it pins Services as the current destination and selects no service, so the bar shows four tabs with Services marked.
Changing the shell for the prototype: not needed. The shell already does it right once a service is selected.

## Watch out
Before showing a prototype, open every app screen that the new screens link to, not only the new screens, and check the navigation state there at 360 and 390.
A fault found after the stamp is committed as its own revision after the stamped commit, with a new manifest hash, and the handoff says which commit is the stamped one.
In WebKit, Back can arrive before React has rendered a state change. A prototype's unsaved-changes guard must be armed in the same tick as the first change, not in a later render.

In the code:
- src/v3/live-edit/fixtures/screens.tsx: R6Screen passes current="services" to AppShell. The option `selected` added on branch design/669-song-manager calls useShellLiveNavScope(path, campus, serviceId) and leaves `current` unset.
- src/v3/shell/AppShell.tsx: `active` becomes 'runsheet' only when `current` is undefined and a scope with a serviceId matches the page.
- gold-stamp/tools/checks.mjs on that branch, section "open service": the five-tab checks.
