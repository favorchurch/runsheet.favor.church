---
title: "The song backfill writes its list through the app's own Save, as the person behind the Rock key"
author: Rico
date: 2026-12-31
branch: office/9e069d6b/T4
cost: { minutes: 1, tokens: 2475 }
id: l-152b5dee
scope: repo
status: active
src: agent
touches:
  - scripts/v3-song-key-backfill.ts
---

## Decided
The song backfill now writes as well as lists. The write run reuses the app's own Save, access resolver and edit check from a plain shell, so the script only maps the app's import paths and stubs Next's page cache. It acts as the person the Rock key belongs to; nobody types a person id. Version history shows the name "Song key update" with that person's id behind it.
A list is sealed with a hash, so an edited list is refused. A service changed since its list was made is left whole, never written around.
The live app shows values written by another process within about 30 seconds; the first open after that can still show the old copy once.

## Tried and ruled out
Listing a song link with an empty base value for a music row: Rock stores "0" there, and the Save does not treat "0" as empty, so it would have refused every such link.
Linking a song on a row that already holds a key: the Save clears the key when the song changes, so such a row is listed for a person instead.

## Watch out
The live app's locks reach the script only with the same REDIS_URL. Production refuses without one, or with a Redis on this machine. Preview goes on with a warning. It also refuses when a test lock is not granted.
Run --env prod from the same commit as the live app, with its REDIS_KEY_PREFIX if it sets one: the coming branch fix/redis-lock-prefix puts a prefix made from VERCEL_ENV before every lock name, so another commit would lock other names.
Production needs VERCEL_ENV=production, or the app refuses the production version store and the script will not start.
The person behind the key must have edit access to every listed service, or the whole run is refused. The dry run says so beforehand.
In a Jest run the setup file names its own public Rock URL, which the script refuses as a second Rock.

In the code: scripts/v3-song-key-backfill.ts (--apply --list), src/lib/v3/songs/backfill/{apply,app,list}.ts, PLAN_CACHE_REVALIDATE_SECONDS in src/server-actions/v3/internal/planCache.ts, tests/song-key-backfill/fakeRock.cjs.
