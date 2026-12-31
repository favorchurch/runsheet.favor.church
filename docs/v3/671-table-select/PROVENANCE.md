# Provenance: issue 671 R3

The prototype is the real app from the branch of issue 670, feat/service-tabs-670 at ec0c0c82 (PR 679, draft, version 2.19.8, holds origin/main up to 834d633d), run in a small Next app, with five mock edits (prototype/mock.patch), one folder of prototype code (prototype/proto671) and one stylesheet inside it. Nothing in src/ on this branch is changed. Content hash e5130dbfc00f (R3): Proto671.tsx, block.ts, data.ts, flags.ts, proto671.css, mock.patch, and the app's layout.tsx, page.tsx and prototype.css, in that order, through `shasum -a 256`, first 12 characters.

R1 (hash 1a48c512349b, base origin/main 3180844c) is commit 4c6d5247 of this branch. R2 (hash b07f1e7220f8, the revision Rico stamped) is commit 6396a713: check it out to see the stamped files as they were. R3 changes two files of it, `prototype/proto671/Proto671.tsx` and `prototype/mock.patch`, and adds `prototype/tools/gap.json` and `evidence/r3`. Main 30cde616 has the same `src` and `public` as ec0c0c82.

The mock.patch of R2 had no line break between its five parts and applied only with fuzz. R3's is regular and was checked on fresh files: the result is the reference, byte for byte.

## Open it
While the designer's session runs: http://127.0.0.1:8671/ on the machine that holds this checkout, and inside the tailnet at port 8671 of that machine (tailscale serve, never public). The index page lists the journeys and has sample spreadsheet rows to copy.
- Editor: `?svc=9` (also 11 and 16). View only: add `&role=viewer`. A press on a tab changes the address to `?service=2292`, as the real routes name a service.
- Phone keyboard (drawn, not real): add `&kb=291`. Touch behaviour on a wide screen: `&touch=1`.
- Text size: `&size=-3` to `&size=3`. Section headings: `&sections=1`. Offline: `&offline=1`.
- The app without the design, as issue 670 leaves it: `&base=1`.

## Rebuild
1. `git archive ec0c0c82 src public | tar -x -C <work>/reference`. Use the archive, not a printed file: a shortened print of workspace.css breaks the page.
2. `cd <work>/reference && patch -p1 < docs/v3/671-table-select/prototype/mock.patch`, and copy `prototype/proto671/` to `reference/src/v3/proto671/`.
3. Copy `prototype/app`, `package.json`, `pnpm-lock.yaml`, `next.config.mjs` and `tsconfig.json` to `<work>/studio`, copy `reference/public` to `studio/public`, run `pnpm install --ignore-workspace --frozen-lockfile` there, then `pnpm exec next dev -p 8671 -H 127.0.0.1`. `<work>` must sit inside the repository so that the app's own packages resolve.
4. Pictures: from the repository root, `node <work>/tools/shot.mjs <out> <work>/tools/r2.json` (also tabs.json, cover.json, checks.json, rooms.json, journeys.json, switch.json, and gap.json for the swatches of R3).

## What is mock
- mock.patch: the table hands its state to the prototype layer and lets view-only cells be selected; the draft gets one Undo step for many activities; the swatches can open upwards; a keyboard height can be set from the address; the 11 AM fixture is new from a template and the 4 PM fixture has another set of columns.
- People and songs are matched against a made-up list in data.ts, at once and in the browser. The real thing asks Rock.
- The editor is a made-up person (id 9, Manila) so that issue 670 keeps the draft per service. The device copy is an empty stand-in: a reload starts clean. A Save stores nothing.
- The phone keyboard is drawn.

Not mock since R2: the service tabs, the dark top bars and the keeping of unsaved changes across a switch. They are issue 670's own code.

## How it was checked
next dev, headless Chromium through Playwright, 2026-12-31 17:45 to 18:15 Manila time. Real key presses, mouse drags and clipboard events. Touch presses on cells and tabs are real taps; the corner dots, press and hold and selected words were set by script. evidence/rooms.json holds the room measurements, evidence/journeys.json what the journeys read back, evidence/switch.json the checks around the tabs. R1 and R2 screens were compared with ImageMagick (`compare -metric AE -fuzz 3%`) below the two top bars.

All names in the screens are made up.

R3 was checked the same way on 2027-01-01, 03:40 to 03:55 Manila time. R2 and R3 captures were compared whole, not only below the top bars.
