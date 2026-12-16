---
title: Runsheet saves read an activity through the list route because the Rock key cannot read one by id
author: Rico
date: 2026-12-16
branch: fix/v3-item-read-401
cost: { minutes: 36, tokens: 241655 }
id: l-738433ec
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/server-actions/v3/plan/__fixtures__/fakeRock.ts
  - src/server-actions/v3/plan/activities.test.ts
  - src/server-actions/v3/plan/operations.ts
  - src/server-actions/v3/plan/saveField.test.ts
---

## Decided
When V3 needs a Rock route the narrowed key lacks, first look for a route the key already holds that returns the same data. Saving runsheets failed for every campus because V3 read one activity by its id. Reading it through the list route with an id filter fixed it in app code, with no Rock grant, cache clear or restart.

## Tried and ruled out
- Granting the by-id route: it works by rule, but it is a prod Auth write that needs its own go, and the list route already covers it.
- Sending editors to the classic editor: picking a runsheet there redirects back into V3.

## Watch out
- Two V3 gaps remain. Creating a service at a new time needs a schedule-create grant. Saving templates probably needs an Edit row on each of the three template attributes (read from the Auth rows, not seen failing).
- Adding an activity never used the by-id read, so adds worked while edits failed.

In the code: readItem in src/server-actions/v3/plan/operations.ts. The fake Rock in plan/__fixtures__ answers 401 on GET ContentChannelItems/{id}, so a return to it fails the tests. Ungranted: POST Schedules (RestAction 2715); Edit on attributes 12175, 12176, 12177.
