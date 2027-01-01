---
title: The song list has a cache of its own so that other saves do not empty it
author: Rico
date: 2027-01-01
branch: office/0689b931/T4
cost: { minutes: 19, tokens: 421749 }
id: l-3ed46a60
scope: repo
status: active
src: agent
touches:
  - src/v3/songs/view.ts
  - src/v3/songs/useSongsAddress.ts
  - src/v3/songs/useSongsPage.ts
  - src/v3/songs/useListPlace.ts
  - src/v3/songs/SongPages.tsx
  - src/v3/songs/SongsScreen.tsx
  - src/v3/songs/edit/SongForm.tsx
  - src/server-actions/v3/songs/readSongForm.ts
  - src/lib/v3/songs/types.ts
  - src/lib/v3/songs/library.ts
---

## Decided
The Songs list is kept on the server in a cache of its own, apart from the general cache of Rock reads, and the browser is given one page of it at a time. An open of Songs cost 5 reads of Rock and about 1.8 MB whenever the general cache was empty, and any save anywhere in Runsheet emptied it, while the songs change only a few times a week. Keeping the whole list on the server is also what lets search, the menu counts and the page be worked out there, so the browser no longer holds the library or the lyrics.

## Tried and ruled out
Leaving the list in the general Rock cache: every write Runsheet sends to Rock empties all of it.

## Watch out
Nothing in a cache entry may depend on who asks: access is decided first, and what a person may see is cut out per request. Next also drops an entry read during a request when that request's path is revalidated, so the entries are read outside the request's store, which leans on a Next internal. Next stores no entry over 2 MB. Saves made in this app drop the entry; a change made in Rock itself can take up to 5 minutes to show.

In the code: src/server-actions/v3/songs/internal/sharedSongs.ts (sharedSongs.test.ts runs the real cache against the internal), src/lib/v3/songs/query.ts (pageOfSongs), docs/caching.md.
