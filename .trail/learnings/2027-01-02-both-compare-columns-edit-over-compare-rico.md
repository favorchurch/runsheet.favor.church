---
title: "Both Compare columns edit over Compare, so Close never switches view"
author: Rico
date: 2027-01-02
branch: office/af7ed84f/T1
cost: { minutes: 1, tokens: 2788 }
id: l-92fc678b
scope: repo
status: active
replaces: l-c3c578bf
src: agent
touches:
  - src/v3/workspace/ServiceWorkspace.tsx
  - src/v3/workspace/workspace.css
  - src/v3/workspace/otherEditor/OtherEditor.tsx
  - src/v3/ui/overlayHistory.ts
---

## Decided
An editor belongs to the view that opened it (Rico, issue 342, 2026-12-20): tapping a time in Compare edits over Compare, and Close returns to the same table, scroll and focus. The compare table itself stays read only.
On 2027-01-02 Rico asked for the same editor over Compare for the other service's column too (issue 759), replacing the earlier choice of opening that service's page. Its page is now opened only without edit rights there, or when that service has unsaved changes waiting, because those are answered there. View-only people still leave Compare at the tapped activity.
This service's editor closes when Compare turns on or off. The other service's stays up when Compare leaves the screen (a dropped connection), so typed words are kept.

## Tried and ruled out
Clearing Compare and then opening the editor over the Timeline: Close then landed on the Timeline, which Rico reported as a bug.
A fixed delay before the other editor's presence leave, or queueing it in afterOverlayStep's single slot: a delay guesses at a slow browser, and a tap waiting to open an editor uses that slot.

## Watch out
No server action just before an overlay's step back: a Back with one in flight makes the app router drop it and load the page anew, losing scroll and focus. Use onceStepsLand. Under 1180px the editor animates out before it closes, so such work must also wait while .v3-ed[inert]. An action already in flight at a close is registered with holdStepsFor, which keeps the closed overlay's step back waiting; after 5 s that step is given up, never made, at the cost of one extra Back press later: every server action the other service's editor causes goes through that. The route's own polls and this service's editor do not yet (issue 780), and the person's own Back on an open editor cannot wait.
Don't reset this service's editor on mount when Compare is off, or a ?activity= deep link loses its editor.
At 1180px and up Compare has no timeline grid, so its editor needs its own fixed-drawer rule.
A test after one that follows a link out of an overlay must wait a second: no overlay steps back until then.

In the code:
- src/v3/workspace/ServiceWorkspace.tsx openService, wasComparing effect
- src/v3/workspace/otherEditor/OtherEditor.tsx Presence, waitingDraft
- src/v3/ui/overlayHistory.ts onceStepsLand, holdStepsFor, HOLD_CAP_MS, LEAVING_MS
- src/v3/workspace/workspace.css .v3-ws-cmp-ed
- Navigation audit: issue 342
