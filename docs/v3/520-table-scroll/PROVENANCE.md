# Provenance: issue 520 R1

The prototype is the real app from origin/main b004dfba, run in a small Next app, with five mock edits and one stylesheet. Nothing in src/ on this branch is changed.

## Rebuild
1. `git archive b004dfba src public | tar -x -C <work>/reference`
2. `cd <work>/reference && patch -p1 < docs/v3/520-table-scroll/prototype/mock.patch`, and copy `prototype/proto520.ts` to `reference/src/v3/proto520.ts`.
3. Copy `prototype/` (app, package.json, next.config.mjs, tsconfig.json) to `<work>/studio`, copy `reference/public` to `studio/public`, install, then `pnpm exec next dev -p 8520 -H 127.0.0.1`.
4. Index page: http://127.0.0.1:8520/. Each scene has New, New + return row (`&back=1`) and Today (`&scroll=today&names=0`). `&size=-3..3` sets the Runsheet text size.
5. Pictures and measures: from the repo root, `node <work>/tools/shot.mjs <out> <work>/tools/full.json`.

## How it was checked
next dev, headless Chromium through Playwright, 2026-12-26 00:00 to 00:13. Synthetic wheel, touch swipes and key presses. Measures are in evidence/results.json and evidence/results-size.json (smallest and largest text). The content hash covers prototype.css, layout.tsx, page.tsx, scenes.json, proto520.ts and the five patched files.

All names in the screens are made up.
