# Provenance, 521 r1

- Source: origin/main b004dfbad20ad4059c3b7cb7601c3f98cfabf62e, taken with git archive (src, public/fonts, public/v3, public/img) into reference/.
- Mock edits inside reference/ only, saved as mock.patch: src/v3/type-controls/look.ts (LOOK_NAMES.green), new src/v3/welcome/Welcome.tsx.
- Studio: studio/ (Next dev app, 127.0.0.1:8521, aliases @/ to reference/src). Scenes: studio/app/scenes.json. Welcome styles: studio/app/prototype.css.
- Run: pnpm dev in studio/ (needs the dispatcher's go), then node tools/shot.mjs evidence/shots tools/spec.json and node tools/checks.mjs evidence, from the main checkout so Playwright resolves.
- Captured 2026-12-26 00:16 to 00:22 Manila, headless Chromium (Playwright), fixtures only, made-up names. No app code, database, API or production touched.
