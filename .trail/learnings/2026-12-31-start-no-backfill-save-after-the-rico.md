---
title: Start no backfill Save after the service day has passed
author: Rico
date: 2026-12-31
branch: office/9e069d6b/T5
id: l-2e2fc596
scope: repo
status: active
src: agent
touches:
  - src/lib/v3/plan/draft/types.ts
  - src/lib/v3/plan/types.ts
  - src/lib/v3/songs/backfill/app.ts
  - src/lib/v3/songs/backfill/apply.test.ts
  - src/lib/v3/songs/backfill/apply.ts
  - src/lib/v3/songs/backfill/cli.test.ts
  - src/lib/v3/songs/backfill/cli.ts
  - src/lib/v3/songs/backfill/list.ts
  - src/lib/v3/songs/backfill/read.ts
  - src/server-actions/__tests__/songKeys.test.ts
---

## Decided
Check the service date in Manila immediately before starting its Save because access checks and Rock reads can delay the start. A Save that started on the service day may finish after midnight.

## Tried and ruled out
Checking the date between the writes of a Save because stopping it midway can leave a service partly written, worse than letting an already-started Save finish shortly after midnight.

## Watch out
Keep the earlier check too because it reports passed services before attempting a Save.

In the code: src/lib/v3/songs/backfill/app.ts and src/lib/v3/songs/backfill/apply.ts.
