---
title: "Inter text in Runsheet is tracked at the favor.church body-copy value, one token for all Inter surfaces"
author: Rico
date: 2026-12-20
branch: feat/inter-tracking-1220
id: l-95e72442
scope: repo
status: active
src: agent
touches:
  - src/v3/styles/tokens.css
---

## Decided
Inter tracking matches favor.church/mnl body copy: -0.3px at 16px, which is -0.0187em. The site sets letter-spacing per element in px, so only the body role maps to Runsheet's body and data text. Headings, bold buttons and caps labels on the site have no Inter counterpart here.

## Tried and ruled out
Per-size tracking steps (the site tightens more at 19px and above). Letter-spacing in em is computed on the list or tbody and inherited as a fixed length, so steps would need per-component rules.

## Watch out
Home has no Inter mode, so it never changes. The D11 fixture shows only the empty Compare state. For screenshots set localStorage runsheet.typeControls.v1 to {v:2,size:0,font:'inter'} and hide nextjs-portal.

In the code: --tc-track in src/v3/styles/tokens.css, read by type-controls.css and editor.css.
