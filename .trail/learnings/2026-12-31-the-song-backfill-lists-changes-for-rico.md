---
title: "The song backfill lists changes for the app's own Save, and reads both ways campuses type a key"
author: Rico
date: 2026-12-31
branch: feat/251-song-key-backfill
cost: { minutes: 49, tokens: 505784 }
id: l-b4773c62
scope: repo
status: active
src: agent
touches:
  - src/lib/v3/songs/backfill/plan.test.ts
  - src/lib/v3/songs/backfill/plan.ts
  - src/lib/v3/songs/titleKey.test.ts
  - src/lib/v3/songs/titleKey.ts
  - scripts/v3-song-key-backfill.ts
  - src/lib/v3/songs/backfill/cli.test.ts
  - src/lib/v3/songs/backfill/cli.ts
  - docs/v3/251-song-key-build/read/after-cards-1440.png
  - docs/v3/251-song-key-build/read/after-cards-390.png
  - docs/v3/251-song-key-build/read/after-editor-1440.png
---

## Decided
The song backfill script lists changes, and writes them only from such a list. The changes go through the app's own Save, one per service, so version history, Undo and the check against someone else's newer edit apply. Anything with more than one reading goes on a list for a person.
The app and the backfill share one reader for keys typed in a title, so both see the same key.

## Tried and ruled out
Reading only the bracket form, "Song (Bb-B)". The first production dry run showed that Brisbane types "Song - Key C#", so all ten of its songs for that Sunday were missed. Manila uses brackets.
Reading production through the connected Rock assistant tool: it refuses raw reads of runsheets and their activities.

## Watch out
Brisbane's activities had no library song linked, while Manila's did, so a key alone is not enough there.
The library key often differs from the played key. Never copy it in as the played one.
A date without a year in a service name is read as this year's, which is wrong around New Year. The script lists such services and does not read them.
Production dry runs are run by Rico's main session, which holds the login. Task panes do not fetch it.

In the code: src/lib/v3/songs/titleKey.ts, src/lib/v3/songs/backfill/, scripts/v3-song-key-backfill.ts (--env prod --first YYYY-MM-DD --backup-dir DIR).
