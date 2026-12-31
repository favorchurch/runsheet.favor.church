---
title: "Copying activities asks the loader whether a service can hold a song, because the song field is hidden from the column list"
author: Rico
date: 2026-12-25
branch: docs/learnings-leftovers-1220
cost: { minutes: 37, tokens: 584648 }
id: l-b5740e35
scope: repo
status: active
src: agent
touches:
  - src/server-actions/v3/internal/sharedPlanSource.ts
  - src/v3/actions/server/copyRows.ts
  - src/v3/actions/fixtures/data.ts
---

## Decided
Copying activities to another service asks the loader directly whether that service can hold a song. The song field stays hidden from the column list, because many screens and exports would otherwise show a raw song number as a column.

## Tried and ruled out
Looking for the song field in the column list. The loader removes hidden fields first, so the answer was always no: the preview wrongly said "Song isn't available in this service." and the row was copied without its song. The old test screen skipped the server check and its sample activities held no songs, so it never showed the fault.

## Watch out
- A music activity with no song picked is stored as "0", but the plan shows it as empty. A save that compares against empty is refused as a conflict.
- Test this with the real loader, not a mocked one.

In the code: hasSongField in src/server-actions/v3/internal/sharedPlanSource.ts, unpickedSongRows in src/v3/actions/server/copyRows.ts, HIDDEN_ATTRIBUTE_KEYS, SONGITEMID. Issue 474, PRs 495 and 509.
