---
title: "A pasted song keeps the library's key as a label, and what the draft knows wins"
author: Rico
date: 2027-01-01
branch: office/380cc7bc/X1
cost: { minutes: 1, tokens: 10752 }
id: l-7e33a24f
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/block/format.ts
  - src/v3/bulk/block/read.ts
  - src/v3/bulk/paste/plan.ts
  - src/v3/workspace/cardsDraft/useCardsDraft.tsx
---

## Decided
A copied song carries two keys in the clipboard block: the one it is played in, and the library's own. The library's key is for the "Original key" label in the service pasted into. It is never written to Rock, and never in the plain text or the visible table another app reads.
What the draft already knows of a song wins over the clipboard, because any web page can write the clipboard. An odd label is dropped alone; the block is still read.

## Tried and ruled out
Trusting the stored played key to be enough: a song with only a library key read no key at all after a paste into a service that never held it, until the page was loaded again.
A guard that let a pasted name replace the "Song from the library" stand-in: it can never matter, because the songs read with the page re-set that entry on every render.

## Watch out
The songs read with the page overwrite what the draft knows on each render. A test of "known wins" passes by that alone unless the song is one only a pick in this session knows.
In the code: ClipSong.original (src/v3/bulk/block/format.ts, read.ts), planPaste (src/v3/bulk/paste/plan.ts), onSongPasted (src/v3/workspace/cardsDraft/useCardsDraft.tsx), tests src/v3/bulk/paste/__tests__/songKeys.test.tsx.
