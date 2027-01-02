# Server caches

Runsheet keeps answers of Rock on the server in more than one place. This file says what the song list keeps, and
why it is not left to the general cache.

## The general cache of Rock reads

`rockFetch` keeps every GET in Redis and in the Next.js data cache for 30 seconds by default, and every write that
Runsheet sends to Rock empties all of it (`bustRockObjectCache`, and the `rock:all` tag).

## The song list has a cache of its own

An open of Songs used to cost 5 reads of Rock and about 1.8 MB whenever the general cache was empty, and any save
anywhere in Runsheet emptied it. The songs change a few times a week, so the list is kept apart
(`src/server-actions/v3/songs/internal/sharedSongs.ts`), in the Next.js data cache, as three kinds of entry:

| Entry | Holds | Dropped by |
|---|---|---|
| mark | a random text | a song save or add in this app |
| library | every song's row and the words of its lyrics | being 5 minutes old, or a new mark |
| usage | the rows that link a song, their values and their runsheets | being 5 minutes old |

- **Nothing in an entry depends on who asks.** Access is decided first. Archived songs, missing details, double
  marks and which services count for Sung are decided per request.
- **Read straight from Rock.** The entries are filled by reads that skip the general cache, so they are not tagged
  or versioned with `rock:all`.
- **Other saves do not empty it.** Besides the tags a cache entry is given, Next drops an entry read during a
  request when the request's path is revalidated, and some saves revalidate every path. The entries are therefore
  read outside the request's store, which leaves those path tags off.
- **A save is seen at once.** `saveSong` and `addSong` drop the mark. The mark is part of the library's key and is
  read before Rock, so a read that began before the save is stored under the old mark, where nobody looks. This is
  the pattern of `rosterCache.ts`, with its one gap: Next stores a new mark without waiting for it, so a mark that
  takes longer to store than a whole save stays.
- **Up to 5 minutes old otherwise.** A change made in Rock itself, or a song linked to a service in Runsheet, can
  take that long to show in the list and its numbers. An open in the last half minute is answered from the entry
  and reads Rock behind the answer, so that the entry is replaced before it is too old to hand out.
- **An empty answer is not kept.** No songs, or nothing to count usage from (no song link, service row or
  runsheet), goes to the request that read it and to no other: the next one reads Rock again, and a good entry
  stays until it is 5 minutes old.
- **Size.** Next stores no entry over 2 MB. An entry over 1.5 MB is logged. An entry that cannot be stored, and a
  cache that is down, cost a read of Rock and not the page.
- **Not in these entries:** the Grow schedules, which a Grow session reads through the general cache as the
  Services list does; one song's page and history; and everything a save or its conflict check reads.

**What the installed app keeps offline of Songs:** only each linked song's title, original key and BPM, inside the
runsheets saved on the device. The list, lyrics, charts and videos are not stored, so they cannot be opened without a
connection, and `/songs` then shows the offline runsheets page.

`scripts/songs-669/measure.ts` repeats the measurement of what an open costs, reading only.
