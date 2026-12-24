---
title: "Runsheet tutorials follow the people the practice screens already sign in as, and private video links last an hour"
author: Rico
date: 2026-12-24
branch: tutorials-1224
cost: { minutes: 103, tokens: 939375 }
id: l-d9e63d98
scope: repo
status: active
src: agent
touches:
  - src/v3/tutorials/TutorialsScreen.tsx
  - src/v3/tutorials/fixtures/index.ts
  - "src/app/api/tutorials/media/[...key]/route.ts"
  - tutorials/app.mjs
  - src/v3/fixtures/registry.ts
---

## Decided
The tutorials follow the people the practice screens already sign in as: Bea Villanueva, a volunteer, for the video for everyone, and Mara Santos for the team leader and editor videos. The plan named Carlo and Ana, but no practice screen signs in as them.
Screens that would show a second person, another date or fixture filler text got their own tutorial versions, built from the live components, so one story holds from Home to Roster.
A tutorial file is served as a link to private storage that ends after an hour. Captions go through the app itself.
Step files are checked with a quick dry run (every click, every callout, every timing phrase) before taking the shared render turn.

## Tried and ruled out
- The volunteer Roster screen without tabs: the live app gives everyone who is not a leader My roster and Team grid tabs.
- Links that end after a few minutes, as first planned: the longest video is about 17 minutes, and the browser keeps reading from the one link it was given.
- Redirecting captions to storage: a browser only loads a caption track from the page's own address.

## Watch out
- Most practice screens show a number beside Roster. The live app never passes one, so the recorder hides it.
- Connect AI is on in production, but older practice screens leave it out of the menu.
- Practice screens may not live in the shared fixtures folder when they import app library code: a test refuses it. Keep them beside their feature.
- The render lock has no queue. A waiting job can be passed over for 40 minutes, so ask the other builders for a turn and hold it once for all stages.
- Whether seeking works on private storage links is not documented. Test it once the store exists.

In the code:
- src/v3/tutorials/fixtures (TUT- ids), tutorials/app.mjs (tidy hides .v3-count), src/app/api/tutorials/media/[...key]/route.ts, src/v3/fixtures/gallery/__tests__/guard.test.tsx.
- GET /mcp on production answers 405, which means RUNSHEET_MCP_ENABLED is on (off answers 404).
