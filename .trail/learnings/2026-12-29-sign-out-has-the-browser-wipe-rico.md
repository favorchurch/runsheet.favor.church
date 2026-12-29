---
title: Sign-out has the browser wipe site storage when the app cannot empty its saved copies
author: Rico
date: 2026-12-29
branch: office/5086ca4c/X1
cost: { minutes: 16, tokens: 275292 }
id: l-4e0ef8f0
scope: repo
status: active
src: agent
touches:
  - src/app/api/device-clear/route.test.ts
  - src/app/api/device-clear/route.ts
  - src/v3/arrival/skeleton/fixtureIndex.ts
  - src/v3/arrival/skeleton/fixtures.tsx
  - src/v3/offline/OfflineSupport.tsx
  - src/v3/shell/__tests__/signOutClears.test.tsx
  - ".scratch/X1/r10/capture.py"
  - ".scratch/X1/r10/dbg.py"
  - ".scratch/X1/r10/spec.json"
  - ".scratch/X1/r10/clear.py"
---

## Decided
When sign-out cannot empty the saved copies in time (the device database does not answer), it leaves through a small same-origin route that sends Clear-Site-Data "storage", which then goes on to the normal sign-out. Marking the clear as owed for a later load was not enough: sign-out has to really remove the copies.

## Tried and ruled out
Only marking the clear owed, or only asking the service worker: the records stayed on the device after sign-out, and no service worker may control the page. A redirect from the route was passed over for a 200 page with a meta refresh, so the header applies to a document being loaded.

## Watch out
The header is all or nothing: in the stuck case it also deletes unsaved drafts and view choices for the site. A store that is only slower than the sign-out wait takes the same route. Checked in Chromium, Firefox and WebKit that it wipes the database even while another tab holds it open.

In the code: src/app/api/device-clear/route.ts, clearThenSignOut in src/v3/offline/OfflineSupport.tsx (SIGN_OUT_WAIT_MS 1500). The fixture gallery (/dev/v3/...) answers 404 unless the dev server runs with V3_FIXTURE_GALLERY=1.
