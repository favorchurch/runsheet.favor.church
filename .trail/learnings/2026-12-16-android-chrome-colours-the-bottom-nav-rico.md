---
title: "Android Chrome colours the bottom nav bar from the page background, not theme-color, so Runsheet's base background becomes dark green"
author: Rico
date: 2026-12-16
branch: docs/trail-learning-smoke-1215
cost: { minutes: 28, tokens: 124995 }
id: l-5d8804b5
scope: repo
status: active
src: agent
touches:
  - ".scratch/runsheet-notes-roster-links-1216/pr-body.md"
  - ".scratch/runsheet-notes-roster-links-1216/review-brief.md"
  - ".scratch/runsheet-notes-roster-links-1216/continuity-note.md"
  - package.json
  - ".scratch/runsheet-notes-roster-links-1216/retake/capture.mjs"
  - ".scratch/runsheet-notes-roster-links-1216/retake/capture-mobile.mjs"
  - ".scratch/runsheet-notes-roster-links-1216/review-brief-2.1.5.md"
  - src/app/globals.css
  - src/app/layout.tsx
---

## Decided
Rico (2026-12-16 13:2x) chose to set the html/body base background in src/app/globals.css to the theme colour #18291f, with every screen painting its own light background, so the phone's bottom system nav bar matches the dark green top bar (release 2.1.5).

## Tried and ruled out
- Setting theme-color alone (PR 226, 2.1.4): it colours only the top browser bar. The bottom bar stayed white.
- Leave it white: not chosen.

## Watch out
Chrome on Android colours the bottom nav bar from the page's root background colour. favorcare.org matches because its body background (#ffb428) equals its theme-color. With a dark base background, any screen that doesn't fill the viewport with its own background shows dark green below its content. That includes short pages, overscroll bounce, sign-in, error and offline pages.

In the code: src/app/globals.css:9-10 (html, body background-color, was #f8fafc !important), theme-color meta in src/app/layout.tsx.
