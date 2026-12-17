---
title: "Measure V3 tab speed on the preview host with main merged first, not on per-PR preview URLs"
author: Rico
date: 2026-12-16
branch: main
cost: { minutes: 11, tokens: 76112 }
id: l-a1b4f23f
scope: repo
status: active
src: agent
touches:
  - ".scratch/runsheet-mobile-tab-speed-1215/measure-preview_throttled.mjs"
  - ".scratch/runsheet-mobile-tab-speed-1215/before-preview_throttled-run1.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/before-preview_throttled-run2.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/before-preview_throttled-run3.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/after-preview_throttled-run1.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/after-preview_throttled-run2.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/after-preview_throttled-run3.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/after-preview_throttled-run4.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/after-preview_throttled-run5.txt"
  - ".scratch/runsheet-mobile-tab-speed-1215/after-preview_throttled-run6.txt"
---

## Decided
Before/after speed timings for the V3 tabs are measured on the sign-in-capable preview host, in two steps: merge current main into the shared preview branch and measure "before", then merge the change and measure "after". Same host, same Rock (rock-preview), same signed-in account, so the numbers compare.

## Tried and ruled out
- Per-PR Vercel preview URLs (*.vercel.app): they cannot sign in, because the Auth0 action only maps the preview host to rock-preview, and every V3 tab needs a session.
- Comparing a preview "after" with a production baseline: rock-preview holds far less data than production, so the server times are not comparable.
- Merging only the change into preview: the preview branch had drifted from main, so its "before" would not have been main.

## Watch out
- Preview's light data hides server-side gains. Revisits from the client router cache (staleTimes 120 s) show the real difference there: about 0.1 s with no request, against 0.4-0.7 s before.
- The first request after a fresh deploy can take ~11 s (cold start). Discard it or take medians over several runs.
- The motion release's loading screens already change the screen about 15 ms after a tap, so "time to first change" no longer separates before from after. Measure until no skeleton or loader is left.

In the code:
- Loaders to wait out: [aria-busy="true"] and .v3-pg-sk (src/v3/shell/PageSkeleton.tsx), and .v3-mini (src/v3/ui/MiniLoading.tsx).
- Router cache: next.config.js experimental.staleTimes.
- Profile used: 390x844, CPU throttle 4x, 150 ms latency, 1.6 Mbps down.
