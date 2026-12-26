---
title: Commit a stamped design unchanged before adding its corrections
author: Rico
date: 2026-12-26
branch: design/543-four-additions
cost: { minutes: 1, tokens: 1547 }
id: l-30c85d3b
scope: repo
status: active
src: agent
touches:
  - docs/v3/543-four-additions/STAMP.md
  - docs/v3/543-four-additions/tools/shot.mjs
  - docs/v3/543-four-additions/tools/checks.mjs
---

## Decided
- Commit the stamped design exactly as it was stamped first, then put the stamp's corrections in a second commit as text. The stamp names a content hash, and that hash can only be checked when one commit still holds the unchanged files.
- Where a stamped picture and the corrected text differ, the text says that it wins, so no new pictures are needed.

## Tried and ruled out
- Trusting passing browser checks alone. A phone menu fix passed its check and looked worse than before. Look at the pictures again after every fix.
- Building the patch and the picture list from normal shell output. The output is condensed on this setup, which silently damaged both.

## Watch out
- A mock that does not compile gives an error on every page, and a capture run then wastes its whole browser turn. Make the capture and check tools stop when the first page does not build.
- Pictures at three widths for 67 scenes made the design folder about 63 MB. Capture fewer scenes or smaller files next time.

In the code: `docs/v3/543-four-additions/STAMP.md`, `docs/v3/543-four-additions/tools/shot.mjs`, `docs/v3/543-four-additions/tools/checks.mjs` (R1 as stamped is commit 88513930, corrections in 96c0f9ec). Use /usr/bin/git diff --output=<file> for the patch and /usr/bin/find for file lists.
