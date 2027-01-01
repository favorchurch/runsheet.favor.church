# Songs, part 2 (issue 669): the Edit and New song form, built beside stamped

Every scene of section A4 at 390, 820 and 1440, stamped on the left (Gold Stamp revision 3, branch
`design/669-song-manager`, `gold-stamp/evidence`) and built on the right, from the `/dev/v3/S669-*` fixture
screens with made-up songs. The pictures of part 1 are not taken again: they stay as approved.

```
SONGS_STAMPED=<design checkout>/gold-stamp/evidence \
  pnpm exec playwright test -c tests/songs-669/playwright.config.ts pictures --project chromium
```

| Picture | Fixture | Pixels that differ (390 / 820 / 1440) |
|---|---|---|
| `edit-and-add--edit-a-song` | `S669-edit` | 0.00 / 0.00 / 0.06% |
| `edit-and-add--new-song` | `S669-new` | 0.00 / 0.00 / 0.06% |
| `edit-and-add--check-before-saving` | `S669-edit-check` | 0.83 / 0.28 / 0.27% |
| `edit-and-add--not-saved-press-save` | `S669-edit-not-saved` | 0.00 / 0.00 / 0.06% |
| `edit-and-add--someone-else-changed-it-press-save` | `S669-edit-conflict` | 0.00 / 0.00 / 0.06% |
| `step--leave-with-changes` | `S669-edit`, then a change and Cancel (`S669-edit-leave` opens with the change typed) | 1.93 / 0.28 / 0.25%: Save is on, see Q8 |
| `pressed--not-saved`, `pressed--someone-else-changed-it` | the two above, after Save | no stamped picture: the stamped ones were taken before Save |
| `edit-offline` | `S669-edit-offline` | no stamped picture |

## Differences from the stamp, and why

| # | Difference | Reason |
|---|---|---|
| E1 | 1440: no Doubles word on the tools line, so the strip ends with Archived. | Part 4 control. It is all of the 0.06%. |
| E2 | Checks before saving: Save is on. | The mock counted its wrong values as the starting ones. In the app they were typed, so there is a change. |
| E3 | The song page has Edit alone, without Add to service and More. | Parts 3 and 4. |
| E4 | Someone else's change: "Someone else, 2 min ago", without a name. | Runsheet saves with one shared Rock key, so Rock knows when but not who. Approved by Rico, 1 January 2027. The time is that of the song's last change, as of pressing Save. |
| E5 | Several details changed by someone else: one choice for each, and the sentence names them all ("Choose the original key and the BPM to keep."). | The stamp draws one detail. |
| E6 | A choice of lyrics or links shows the sections or links that differ, in full. | The stamp draws a short value only. |
| E7 | When the server says why it did not save, the red note holds its sentence and "What you typed is kept." | The stamped sentence is kept for a save that got no answer. |

## For the designer: where the stamp is silent

| # | What the build does |
|---|---|
| Q1 | While the song is read for its form: the app's "Loading song" line. When it cannot be read: "Could not load this song." with Try again, as on the song page. |
| Q2 | The same address twice under Chord sheets: "This link is already in the list." Without it the second link would be lost without a word. |
| Q3 | A section that the form named and that has no words is not saved. One that the person named, pasted or already had is kept. The stamp dropped every section without words. |
| Q4 | Words pasted before the first Verse, Chorus or Bridge line stay under the section's own name. The stamp dropped them. |
| Q5 | While a theme is typed, a known one is added when it is picked, or with Enter or a comma. The stamp added "Joy" while "Joyful" was typed. |
| Q6 | Edit puts the focus on the form and not in a field, so a phone does not open its keyboard over the song. New song starts in Title, as stamped. |
| Q7 | On a screen lower than 500 px the save bar ends the form and does not stay over it. |
| Q8 | Save in the leave question works, and is off only when it cannot save: a wrong value, or no connection. The stamp drew it off. Approved by Rico, 1 January 2027. When that save fails or meets someone else's change, the person stays and sees why. |
