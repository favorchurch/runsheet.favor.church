# Songs, part 1 (issue 669): built beside stamped

Every library scene at 390, 820 and 1440, stamped on the left (Gold Stamp revision 3,
branch `design/669-song-manager`, `gold-stamp/evidence`) and built on the right, from the
`/dev/v3/S669-*` fixture screens with the mock's made-up songs.

Taken again with:

```
SONGS_STAMPED=<design checkout>/gold-stamp/evidence \
  pnpm exec playwright test -c tests/songs-669/playwright.config.ts pictures --project chromium
```

## Differences, and why

| # | Difference | Reason |
|---|---|---|
| D1 | No New song button. Under 1180 the list starts higher. | Part 2 control. |
| D2 | Offline: no "Songs need a connection." under the tools line. | It is the reason line of New song, so it comes with part 2. Part 1 has no change control. |
| D3 | No Doubles word on the tools line, so on a phone the strip can rest one word further left. | Part 4 control. |
| D4 | The Doubles scene (`the-library--doubles`) is not built. | Part 4 view. |
| D5 | An archived song reads "Archived", not "Archived 4 Oct". | The library answer holds no archive date, and Rock does not record one. |
| D6 | No songs yet: "0 songs", not "35 songs". | The mock's scene empties the rows and keeps its count. |
| D7 | No songs yet: the second line reads "Songs your team adds appear here." | The stamped editor sentence names New song, a part 2 control. |

With the part 2 and part 4 buttons drawn into the built page by hand, the list scenes differ from the
stamped pictures in under 0.1% of pixels, apart from D2, D5 and D6/D7.

## Not in the stamped pictures

- "Could not load when songs were sung." over the list, when the numbers cannot be read.
- "Could not search the lyrics." over the list, when Find cannot read them.
- The open song is part of the next task. Its place is here: the dark bar with Back under 1180, the
  400 panel with Close from 1180.

## For the designer

The stamped loading line is plain text with the spinner before it, because the mock did not load the
stylesheet of the app's loading line. The build matches the picture. If the app's own line was meant,
as on Services, remove the two `.v3-mini` rules in `src/v3/songs/library.css`.
