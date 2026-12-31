# Provenance: issue 671 R1

The prototype is the real app from origin/main 3180844c, run in a small Next app, with five mock edits (prototype/mock.patch), one folder of prototype code (prototype/proto671) and one stylesheet inside it. Nothing in src/ on this branch is changed. Content hash 1a48c512349b: Proto671.tsx, block.ts, data.ts, flags.ts, proto671.css, mock.patch, and the app's layout.tsx, page.tsx and prototype.css, in that order.

## Open it
While the designer's session runs: http://127.0.0.1:8671/ on the machine that holds this checkout. The index page lists the journeys and has sample spreadsheet rows to copy.
- Editor: `?svc=9`. View only: add `&role=viewer`.
- Phone keyboard (drawn, not real): add `&kb=291`. Touch behaviour on a wide screen: `&touch=1`.
- Text size: `&size=-3` to `&size=3`. Section headings: `&sections=1`. Offline: `&offline=1`.
- The app as it is today: `&base=1`. Desktop top bars light as on main: `&dark=0`.

## Rebuild
1. `git archive 3180844c src public | tar -x -C <work>/reference`
2. `cd <work>/reference && patch -p1 < docs/v3/671-table-select/prototype/mock.patch`, and copy `prototype/proto671/` to `reference/src/v3/proto671/`.
3. Copy `prototype/app`, `package.json`, `pnpm-lock.yaml`, `next.config.mjs` and `tsconfig.json` to `<work>/studio`, copy `reference/public` to `studio/public`, run `pnpm install --ignore-workspace --frozen-lockfile` there, then `pnpm exec next dev -p 8671 -H 127.0.0.1`. `<work>` must sit inside the repository so that the app's own packages resolve.
4. Pictures: from the repository root, `node <work>/tools/shot.mjs <out> <work>/tools/r1.json` (also cover.json, checks.json, rooms.json).

## What is mock
- mock.patch: the table hands its state to the prototype layer and lets view-only cells be selected; the draft gets one Undo step for many activities; the swatches can open upwards; a keyboard height can be set from the address; the 11 AM fixture is new from a template and the 4 PM fixture has another set of columns.
- People and songs are matched against a made-up list in data.ts, at once and in the browser. The real thing asks Rock.
- The 9AM, 11AM and 4PM buttons switch the service, standing in for the tabs of issue 670. A switch drops the unsaved changes of the service left, which issue 670 keeps.
- The dark desktop top bars repeat the phone's rules from 900 up, standing in for the lane that builds them.
- The phone keyboard is drawn.

## How it was checked
next dev, headless Chromium through Playwright, 2026-12-31 16:10 to 16:40 Manila time. Real key presses, mouse drags and clipboard events. Touch presses on cells are real taps; the corner dots, press and hold and selected words were set by script. evidence/rooms.json holds the room measurements.

All names in the screens are made up.
