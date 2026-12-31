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

## One song and the song sheet

| # | Difference | Reason |
|---|---|---|
| D8 | No Add to service, Edit, More, or Restore buttons. | Part 2–4 controls. |
| D9 | An archived song reads "Archived. Not offered for new picks. Services that used it still show it." with no date or name. | Rock does not record who archived the three existing archived songs or when. |
| D10 | The small last line uses the full year ("Changed 1 Dec 2026."), omits "by <name>", and omits any combine note. | Part 1 reads dates (`added`, `changed`) only; combine is part 4. |
| D11 | Tapping Video loads `https://www.youtube-nocookie.com/embed/...` on first tap instead of the mock's placeholder message. | Real player behavior, deferred until first tap. |
| D12 | Offline (`one-song--offline`): no "Songs need a connection." line in the song page or panel. | Reason line for the disabled Add to service and Edit buttons (part 2 controls, same as D2). |
| D13 | The song's dark green top bar is slightly shorter than the mock's panel bar from 1180, and under 1180 its Back arrow sits slightly further left. | Uses the app's service screen bar (`v3-svc-top` / `v3-svc-bar`) from `main`. |
| D14 | The rail shows the app's orange current-page bar (`shell.css`) instead of the mock's tint-only highlight, and `tablet-step--song-video` stops slightly higher in the scroll. | App shell style; `scrollIntoViewIfNeeded()` stops earlier without the part 2 action row. |

From 1180 with a song open, the page heading "Songs", its sub line, Find and the table share one left edge (checked at 1180, 1440 and 1920 in `tests/songs-669/songs.pw.ts`). The service song sheet dialogs at 390, 820 and 1440 match the stamped pictures (only the library buttons behind the scrim differ, D1/D3/D4).

## Not in the stamped pictures

- "Could not load when songs were sung." over the list, when the numbers cannot be read.
- "Could not search the lyrics." over the list, when Find cannot read them.
- "Sung · number not loaded" on the closed Sung line when the usage read fails (still opens).
- "Could not load this song." with Try again when `readSong` fails.

## For the designer

The stamped loading line is plain text with the spinner before it, because the mock did not load the
stylesheet of the app's loading line. The build matches the picture. If the app's own line was meant,
as on Services, remove the two `.v3-mini` rules in `src/v3/songs/library.css`.
