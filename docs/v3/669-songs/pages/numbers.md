# Songs in pages: numbers before and after (issue 669)

Measured on 2 January 2027 with the same method for both: reads only, three runs. "Before" is the Songs list that sent
the whole library to the browser. "After" is `36aa60f2`, and its script is `scripts/songs-669/measure.ts`.

The times are from one computer straight to Rock. They are not those of a signed-in person on the live app.

## An open of Songs, and Rock

| | Before | After |
|---|---|---|
| Cold open, Rock reads | 5 | 5 |
| Cold open, bytes from Rock | 1,826,228 | 1,125,915 |
| Cold open, seconds to the list | not recorded | 0.26 to 1.04 |
| Cold open, seconds with its numbers | not recorded | 0.79 to 1.89 |
| Warm open, Rock reads | not recorded | 0 |
| A Runsheet save | empties the cache | 0 reads on the next open, after an unrelated save |
| Kept for | 30 seconds by default | up to 5 minutes |

## What the browser gets

| | Before | After |
|---|---|---|
| The list | 479 songs, 117,992 bytes (23,160 gzip) | a page of 50 of 476 songs, 16,103 bytes (4,542 gzip) |
| Its numbers | not recorded | 607 bytes (186 gzip) |
| The first search | 362,577 bytes (100,068 gzip) of lyrics | 436 results, 16,202 bytes (4,621 gzip), 0 Rock reads |

## The cache entries

After the change the entries measured are 499,026 and 118,123 characters, under Next's limit of 2 MB.
