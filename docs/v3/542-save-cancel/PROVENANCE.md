# Provenance: issue 542 R1

- Content hash 806e1fec90fc: sha256 over studio/app/prototype.css, layout.tsx, page.tsx, Layer.tsx, scenes.ts, reference/src/v3/proto542.tsx and mock.patch, in that order, first 12 characters.
- Source: origin/main 897896f2626d5c711a78508cf01cc366759d074d, taken with git archive (src, public/fonts, public/v3, public/img) into reference/.
- Mock edits inside reference/ only, saved as mock.patch: src/v3/editor/ActivityEditor.tsx (Cancel and Save, "Changed" marks), src/v3/live-edit/WorkspaceBar.tsx (Reordering: Cancel and Save), src/v3/live-edit/fixtures/screens.tsx (a draft activity). New file reference/src/v3/proto542.tsx.
- The Table's bar, cell and row marks, dialogs and toasts are in studio/app/Layer.tsx and prototype.css. They sit on top of the real grid and are not app code.

## Rebuild
1. `git archive 897896f2 src public/fonts public/v3 public/img | tar -x -C <work>/reference`
2. `cd <work>/reference && patch -p1 < docs/v3/542-save-cancel/mock.patch`, and copy reference/src/v3/proto542.tsx into it.
3. Copy studio/ to <work>/studio, copy reference/public to studio/public, install, and make the app's node_modules reachable from <work> (a link to the checkout's node_modules works).
4. `next dev -p 8542 -H 127.0.0.1` in studio/ (needs the dispatcher's go). Index: http://127.0.0.1:8542/. Each scene: `?s=<id>`, ids in studio/app/scenes.ts.
5. Pictures: `node tools/shot.mjs <out> tools/spec.json`. Checks: `node tools/checks.mjs <out>`. Run both from the main checkout so Playwright resolves.

## How it was captured
next dev, headless Chromium through Playwright, one page at a time, 2026-12-26 09:55 to 10:08 Manila. 28 scenes at 390x844, 820x1180 and 1440x900: 84 pictures in evidence/shots, named <scene>-<width>.png. Fixtures only, made-up names. No app code, database, API, Rock or production touched.
