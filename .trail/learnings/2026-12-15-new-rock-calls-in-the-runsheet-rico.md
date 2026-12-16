---
title: "New Rock calls in the runsheet app need a matching grant row first, or they 401 on prod"
author: Rico
date: 2026-12-15
branch: docs/trail-learning-smoke-1215
cost: { minutes: 9, tokens: 227411 }
id: l-04dcead5
scope: repo
status: active
src: agent
touches:
  - ".scratch/runsheet-smoke-fixes-1215/paths.sh"
---

## Decided
Every new Rock REST call in this app also needs a matching row in rock-security's runsheet grant manifest. The prod key is narrowed to exactly those calls, so an unlisted call answers 401 in prod and works in dev.

## Watch out
The V3 roster and services added calls that were never granted: GET GroupTypes, GET DefinedValues and GET Locations (roster), PUT Attendances/ScheduledPersonConfirm and ScheduledPersonDecline (accept and decline), and POST Schedules (New service). Running several reads with Promise.all hides later 401s behind the first one, so read every 401 in the logs before scoping a grant.
The key-level probe in rock-security (k2_scope_probe) cannot load this account's key (RockAPIError on its UserLogin). Verify a grant with a signed-in roster load in ego-browser instead.

In the code: rock-security data/runsheet_rest_grants.csv and scripts/k28_grant_runsheet.py. To list this app's Rock calls, grep rockGet/rockPost/rockPut/rockPatch/rockDelete/readAllPages/readChunked under src.
