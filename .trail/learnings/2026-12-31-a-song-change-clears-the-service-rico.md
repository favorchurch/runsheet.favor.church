---
title: "A song change clears the service key on the server, and the key is always written after its song"
author: Rico
date: 2026-12-31
branch: office/9e069d6b/T1
cost: { minutes: 45, tokens: 764559 }
id: l-da1cbcca
scope: repo
status: active
src: agent
touches:
  - package.json
  - scripts/v3-song-keys-field.ts
  - src/constants/runsheetColumns.ts
  - src/lib/v3/plan/fields.ts
  - src/lib/v3/plan/planModel.ts
  - src/lib/v3/plan/types.ts
  - src/lib/v3/songs/field/cli.test.ts
  - src/lib/v3/songs/field/cli.ts
  - src/lib/v3/songs/serviceKey.ts
  - src/server-actions/__tests__/songKeys.test.ts
---

## Decided
- A song key belongs to one song on one activity, so the server clears the stored key in every save that changes or removes the song. Older open tabs send whole rows with the key they loaded, so a whole-row save never writes a key onto an existing row. Only a save that names the key does.
- The old key is cleared before the new song is written, and put back if Rock refuses the song. Rock has no transactions, and a missing key is safer on a Sunday than a key on the wrong song.
- Anything that writes fields one at a time (version restore, Undo of a copy, offline restore, apply) writes the song first and the key after it, and leaves the key when the song was not written.

In the code: rockBulkSaveRunsheetItems and writeCopiedField are the two places that write a song. SONGKEYS is hidden like SECTION, so no column list names it. src/server-actions/__tests__/songKeys.test.ts.

## Tried and ruled out
- Treating a whole-row save's key as the row's own when it differs from the stored one. A tab loaded before someone else's key change would put a stale key on the new song.
- Writing the song first and clearing the key after. A retry finds the song already stored and never clears.

## Watch out
- A new list of "every field of a row" must include SONGKEYS by name, or copies drop it. The plan's columns never contain it.
