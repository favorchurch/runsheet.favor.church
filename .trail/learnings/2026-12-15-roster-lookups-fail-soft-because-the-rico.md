---
title: "Roster lookups fail soft because the Rock key is refused on Locations and DefinedValues, and a major version bump needs the cookie refreshed on logout"
author: Rico
date: 2026-12-15
branch: fix/smoke-1215-roster-loop-titles
cost: { minutes: 1, tokens: 1843 }
id: l-0c570a24
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/middleware.ts
  - src/server-actions/v3/roster/rockMyRoster.ts
---

## Decided
The roster's role, place and decline-reason lookups fail soft, because the runsheet's Rock REST key gets 401 on the Locations and DefinedValues controllers. The roster loads, but those fields stay blank until Rock grants the key View on those controllers (a Rock prod change, held for Rico's go).
A stale version cookie is refreshed on the logout redirect itself. Logout never clears it, so a major version bump otherwise loops every signed-in user with an old cookie.

## Tried and ruled out
Using $expand=Location instead of the Locations read: it could not be tested against the runsheet's key, so it was not shipped.

## Watch out
Any major version bump in package.json makes every existing favor-connect-major-version cookie stale.
Jest picks up copies under .scratch/ unless --testPathIgnorePatterns='/.scratch/' is passed.

In the code: src/middleware.ts, src/server-actions/v3/roster/rockMyRoster.ts (readOptional), PR 209. Prod log signature: "[rockFetch] 401 GET .../api/DefinedValues" and "[v3-roster] assignments read failed".
