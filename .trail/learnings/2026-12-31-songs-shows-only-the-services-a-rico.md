---
title: "Songs shows only the services a person can already open, and reads all songs in one go"
author: Rico
date: 2026-12-31
branch: feat/songs-669-part-1
cost: { minutes: 70, tokens: 614367 }
id: l-14750378
scope: repo
status: active
src: agent
touches:
  - src/v3/songs/__tests__/SongReader.test.tsx
  - docs/v3/669-songs/part-1/README.md
  - docs/v3/669-songs/part-1/desktop-in-a-service-existing-screens--song-sheet-of-an-archived-song.jpg
  - docs/v3/669-songs/part-1/desktop-in-a-service-existing-screens--song-sheet-with-the-way-into-songs.jpg
  - docs/v3/669-songs/part-1/desktop-one-song--a-song.jpg
  - docs/v3/669-songs/part-1/desktop-one-song--archived-song.jpg
  - docs/v3/669-songs/part-1/desktop-one-song--as-a-reader.jpg
  - docs/v3/669-songs/part-1/desktop-one-song--as-an-editor.jpg
  - docs/v3/669-songs/part-1/desktop-one-song--history-did-not-load.jpg
  - docs/v3/669-songs/part-1/desktop-one-song--history-loading.jpg
---

## Decided
Part 1 of the song manager (issue 669) only reads. A song's count and history hold only services the person can already open in Services. History of every campus would be new access, so Rico decides that first. The rule sits in one function that the count and the history both use.

The number for Sung arrives in the background and the list of services is asked for only when the line is opened. All songs are read in one batched read, so the number of Rock reads per screen does not grow with songs, rows or services.

## Tried and ruled out
Counting per song or per service in Rock: 479 songs would mean hundreds of reads. One joined read of rows and songs was about 3,100 rows and 0.7 seconds on production.

Showing who archived a song and when, as in the design: Rock does not record it for the three songs archived before this.

## Watch out
No service screen opens the song sheet yet, so its Open in Songs link and Archived mark are not reachable from a service. Where a tap opens it is a design choice still to be made. When it is wired up, the song details read must say itself whether the song is archived.

The YouTube id reader for songs misses m.youtube.com and takes wrong ids from channel pages. Fix it with adding and editing songs (part 2).

In the code: usesFor in src/lib/v3/songs/usage.ts, openSong in src/v3/actions/ServiceActions.tsx, rockGetSongDetails, extractYouTubeVideoId. A Rock song with Status 2 is active, Status 1 is archived.
