---
title: "Compare swipes, Back and the Fit drift: measure the real page, copy the design's line heights, and keep one Back listener"
author: Rico
date: 2026-12-22
branch: docs/learnings-leftovers-1220
cost: { minutes: 453, tokens: 1550785 }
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
  - ".scratch/marathon-1221/R-fit/continuity.md"
  - ".scratch/marathon-1221/R-fit/b430.mjs"
  - ".scratch/marathon-1221/R-fit/b432.mjs"
---

## Decided
- A box that scrolls sideways must also be told not to scroll up and down. Otherwise the browser lets it, and a few extra pixels make iPhone Safari give the first swipe to the box instead of the page.
- To match the stamped Bulk edit design, copy its line heights exactly. Do not tune them to reach whole-pixel rows.
- One listener handles Back for both the view in the address and the return to Compare, in a fixed order.
- Unknown one-word addresses must get the finished static Page not found page. Only real service numbers may reach the old short-link route.
- Before blaming a release for a fault found in its read-back, run the same test on builds without and with the change, with the same network delay. Here both blanked 6 of 50, so nothing was reverted.

## Tried and ruled out
- Finding the extra pixels in the made-up gallery: 5,000 layouts had none. The real page had 3. Measure the real page early.
- Blaming the Fit scale or the MC2 row for the 1px drift: both already matched the design. Two song rows above it were 1/32px short.
- Two separate listeners for Back: a real browser applies the first one's update before the second runs, so the second saw Compare already on and restored nothing.
- Blaming the change that restores the Classic look on that page: the blank rate was the same without it.
- Testing on localhost with no network delay: it nearly hides the fault (0 of 50 and 1 of 50). With 60 ms it shows in about 1 visit in 8.
- Opening the previous production deployment by its own address to compare: it needs a Vercel login, and the app then redirects to the live site. A script without a login measures Vercel's login page, which has a heading too and so looks like a pass. Branch previews in a signed-in browser do work.

## Watch out
- After Back in the gallery, Compare can look blank for about 3 seconds. That is the page's leaving fade, which starts when a tapped link has another path (issue 432). It does not happen on a service's own address.
- Two Office runs that each bump the version conflict on that one line at landing. Let the later run merge main and keep its own number.

In the code: `.v3-cmp-xs` in src/v3/actions/actions.css, `.v3-bk-song` in src/v3/bulk/bulk.css, `onHistoryStep` in src/v3/workspace/ServiceWorkspace.tsx, `onStep` in src/v3/workspace/useViewParam.ts, `opensAnotherPage` in src/v3/shell/pageTransition.ts. Real swipes in the simulator: `axe swipe`. PRs 427, 428, 429, 431.
- A page that calls notFound() while rendering can make Next send an empty shell that the browser must build. If its stylesheet requests are aborted, the page stays empty. An address that matches no route gets finished HTML.
- A Back test in a reused Chromium tab goes wrong once history reaches 50 entries. Use a new tab for each case.

In the code: `src/app/[channelId]/page.tsx` as of 2.8.1, `src/middleware.ts`, `src/app/not-found.tsx`. Compare `/no-such-page` with `/no/such/page` on `next build` and `next start`, using CDP `Network.emulateNetworkConditions` with latency 60. Issues 433 and 438.
