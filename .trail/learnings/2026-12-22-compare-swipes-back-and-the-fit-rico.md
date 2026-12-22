---
title: "Compare swipes, Back and the Fit drift: measure the real page, copy the design's line heights, and keep one Back listener"
author: Rico
date: 2026-12-22
branch: docs/learnings-leftovers-1220
cost: { minutes: 326, tokens: 1015032 }
id: l-50d4d37f
scope: repo
status: active
src: agent
touches:
  - ".scratch/marathon-1221/R-tali/continuity.md"
  - ".scratch/59509266/walk.mjs"
  - ".scratch/59509266/walk-live.mjs"
  - ".scratch/59509266/walk-u.mjs"
  - ".scratch/59509266/walk-u3.mjs"
  - ".scratch/59509266/walk-ge.mjs"
  - ".scratch/59509266/walk-save.mjs"
---

## Decided
- A box that scrolls sideways must also be told not to scroll up and down. Otherwise the browser lets it, and a few extra pixels make iPhone Safari give the first swipe to the box instead of the page.
- To match the stamped Bulk edit design, copy its line heights exactly. Do not tune them to reach whole-pixel rows.
- One listener handles Back for both the view in the address and the return to Compare, in a fixed order.

## Tried and ruled out
- Finding the extra pixels in the made-up gallery: 5,000 layouts had none. The real page had 3. Measure the real page early.
- Blaming the Fit scale or the MC2 row for the 1px drift: both already matched the design. Two song rows above it were 1/32px short.
- Two separate listeners for Back: a real browser applies the first one's update before the second runs, so the second saw Compare already on and restored nothing.

## Watch out
- After Back in the gallery, Compare can look blank for about 3 seconds. That is the page's leaving fade, which starts when a tapped link has another path (issue 432). It does not happen on a service's own address.
- Two Office runs that each bump the version conflict on that one line at landing. Let the later run merge main and keep its own number.

In the code: `.v3-cmp-xs` in src/v3/actions/actions.css, `.v3-bk-song` in src/v3/bulk/bulk.css, `onHistoryStep` in src/v3/workspace/ServiceWorkspace.tsx, `onStep` in src/v3/workspace/useViewParam.ts, `opensAnotherPage` in src/v3/shell/pageTransition.ts. Real swipes in the simulator: `axe swipe`. PRs 427, 428, 429, 431.
