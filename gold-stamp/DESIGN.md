# Runsheet Songs · the song manager · R3

Designer: Fable 5.2. Status at hand-over: AWAITING GOLD STAMP. Issue: favorchurch/runsheet.favor.church 669.

## Open it
- Scene list: /review. "Try it" is the working prototype for each role, the rest are fixed states.
- Made-up songs, people and services. Nothing saves, nothing reaches Rock. Reload starts over.
- Home, Roster, Services and an open service are the app's own fixture screens, so the navigation works.

## What changed in R3
Rico, 2026-12-31, on the open service in the prototype: "Wait I'm on a live runsheet yet there's no runsheet tab". A fault of the prototype, not a new design. The fixture screen of an open service did not name its service to the shell, so the bar showed four tabs with Services marked. Corrected to the app's own rule, already in A1: while a service is open or live the phone and tablet bar holds five tabs, Runsheet last. Inside the service Runsheet is the marked one, as a soft orange tile with a dot while that service is running. In the desktop rail Runsheet is the marked link. Back in Songs with no live service the bar has four tabs again. Nothing else changed: no Songs screen moved.

## What changed in R2
Rico on R1, 2026-12-31: "Sung x times - make it expandable first, collapsed by default, loading in bg then load only when expanded". Only A3 changed, with its states. Everything else is R1.

## Intent
Rico, 2026-12-31: "Runsheet songs, I want a song manager as well for runsheet. We had one in v1." The seven locked points of issue 669. Added during the design, also Rico, 2026-12-31: "I want Youtube embeds for those with youtube, but keep it below." and the song's top bar dark green on desktop, as the service screen's bars will be.

## A1 Songs, the fourth destination
- Navigation: Home, Roster, Services, Songs. Icon: the music note the song lines already use. Rail at 900 and up, bottom bar under it. While a service is open or live the phone bar holds five tabs (Runsheet stays last).
- Page bar: "Songs", then "476 songs · one library for every campus". No campus menu: there is one library.
- One tools line, the Services filter line: a Find box (title, artist, CCLI, themes, lyrics), then words that open a short menu: Key, Tempo, Theme, Sort. A chosen one turns dark and says what it holds ("Original G"). People who can edit also get Missing (pick one gap: original key, BPM, lyrics and so on, each with its count) and Archived. Admins also get Doubles with its count. Every filter is in the address, so Back undoes it.
- New song: the primary button where New service sits. Only for people who can edit.
- From 600: a table. Title, Artist, Original key, BPM, Time, Themes, Last sung, Sung. Title, Last sung and Sung sort from the header. Only the column header stays while scrolling. From 600 to 1179, and while a song is open beside it, the table drops Time and Themes, and under 1180 the artist sits under the title.
- Under 600: two-line rows that touch the screen sides. Title, then "artist · original G · 72 BPM". Right: last sung date, then "MNL · 11×".
- Gaps are normal, so an empty value is the app's muted dash. No warning marks per row. The Missing word is how gaps are worked through.
- A title that is in the library more than once carries a small "Double" mark for people who can edit.

## A2 One song
- Under 1180 it is its own page with the service screen's top bar and Back. From 1180 it opens beside the list in a 400 panel, the row stays marked, and another row can be opened without closing. The top bar is dark green at every width.
- Order: actions, facts, themes, chord sheets, Sung, Lyrics, Video, and one small line on when it was added and last changed.
- Facts: Original key, BPM, Time, CCLI. The library key is always written "Original key" or "original G", never "Key G".
- Actions, only for those who may: Add to service (primary), Edit, and for admins a More menu with Combine with another and Archive.
- Video: songs with a YouTube link show the player last on the page. It loads on the first tap. The service's own song sheet keeps its Watch on YouTube button.

## A3 Sung: the history
- Sung is one closed line on every song: "Sung 11 times", at the right "last 6 Dec 2026" and a chevron. It is closed each time a song is opened.
- The song page never waits for it. Facts, lyrics and video show at once. The number and the last date arrive in the background. Until then the line reads "Sung" with a small spinner. If the number cannot be read the line reads "Sung", "number not loaded", and still opens.
- The list of services is read only when the line is opened, the first time. Inside the line: "Loading services", or "Could not load where this song was sung." with Try again. Closing and opening again does not read it twice.
- A song never sung and not planned reads "Not sung yet" and has nothing to open. Not sung but planned: "Not sung yet", "1 coming".
- Opened, first "Last SUN 6 Dec 2026 · MNL 9AM · Key A".
- "Played in G ×4 (original) · A ×1", then "Key not recorded for 6 older services" when that is so.
- Coming services first, then Past. Each row: day and date, campus short code and time, the service's name where there is room, and the key played. The row opens that service.
- The key played is bold "Key A". A service with no key of its own reads muted "original G". An older service with no key on record shows the dash.
- Campus words (MNL 5, BNE 4) filter Past. Five rows show, then "Show all 11".

## A4 Edit and New song
- Edit turns the song's place into the form. Title, Artist, Original key (Not set, then the 28 keys of issue 251), BPM, Time, CCLI, Themes (known themes are offered), YouTube link, Chord sheets (name and link), Lyrics in sections.
- Under the key: "The original key is the song's own. The key for one service is set in that service."
- The bar at the bottom holds the one sentence that matters before saving: "One library: this changes the song for every campus." Then Cancel and Save. Save is off until something changed.
- Lyrics: each section has a name (Verse 1, Chorus and so on are offered) and its words. One menu per section moves or removes it. A whole song pasted into an empty section splits at Verse, Chorus, Bridge lines. "Add a section" is the whole row with a muted plus.
- New song: a title that is already in the library is pointed out at once, with "Open it".
- Checks before saving: a title, BPM from 30 to 300, CCLI digits, links start with https.
- Not saved: a red note, what was typed is kept, Save becomes Try again.
- Changed by someone else meanwhile: the two values side by side, pick one, the rest saves.
- Leaving with unsaved changes (Back, Cancel, the X, another song) asks with the app's own Leave dialog.

## A5 Add to a service
- From the song: Add to service opens a small sheet. Step 1: the coming services this person may edit, soonest first. Admins with several campuses get the campus words. A service that already has the song says "Has it".
- Step 2: the service's activities with their times. The first free song row is chosen already. A row that has a song says what it replaces, and the button reads Replace. The last row, muted with a plus, makes a new activity at the end.
- "Key for this service": the field of issue 251, starting on "Original, G".
- After Add: a toast with Undo, and the service is under Coming on the song.

## A6 Doubles
- Doubles lists the alike titles in groups with a Combine button per group. A song's More menu has "Combine with another" for doubles spelled differently.
- The Combine sheet: the song to keep (the most sung is chosen), then only the details that differ or that the kept song lacks, each with its choice. Themes and chord sheets are all kept. Then what happens: how many services move, past and coming, that each keeps the key it was played in, that the others leave the library and the search, and that nothing is deleted.
- After Combine: a toast with Undo. Undo also stays on the kept song: in More, and in its last line ("Combined with 2 doubles on 31 Dec by Mara Santos: 5 services moved here. Undo").
- The folded songs are listed under Archived as "Combined into ...". Opened, they say where they went, with Open it and Undo.

## A7 Archive
- More, then Archive. It happens at once with an Undo toast, because nothing is lost. The toast says when the song is still in coming services.
- An archived song is out of the list and out of the song search of a service. Under Archived it is muted. Its page says who archived it and when, that services which used it still show it, and has Restore for admins.
- In a service, the song sheet of an archived song carries "Archived in Songs".

## A8 Who sees what
| | Reader | Editor | Admin |
|---|---|---|---|
| Find, Key, Tempo, Theme, Sort, open a song, history, lyrics, video | yes | yes | yes |
| New song, Edit, Add to service, Missing, Archived list | no | yes | yes |
| Doubles, Combine, Archive, Restore, Undo combine | no | no | yes |
A control a person may not use is not drawn.

## A9 The existing song screens
- Song sheet in a service: gains "Open in Songs" in its footer and the Archived mark. Nothing else changes. Its keys are issue 251's.
- Song search in the editor and the table: unchanged. Archived and folded songs are not found.
- The song line under an activity: unchanged, also for an archived or combined song. A combined song shows the kept song's title.

## States
Loading (the page bar and tools stay, one loading line). Could not load, with Try again. No songs yet. Nothing found, with Clear filter. Offline: the app's strip, everything readable, every change control off with "Songs need a connection." Sung closed, opened, its number still loading, its list loading and its list failed. Saving, not saved, changed by someone else, checks before saving. No doubles. No archived songs. A song with nothing filled in and never sung. A long title with many themes.

## v1 parity (W4)
| v1 | Now |
|---|---|
| Song search while editing a cell | Stays in the editor and the table |
| Song window with key, BPM, lyrics, files | Stays as the song sheet, and is the song's page in Songs |
| Key typed in the title, "Title (Key)" | Issue 251 reads it as the key played. The history shows it |
| A song manager screen | Git history has none. Songs is the new one |

## Pre-show checklist
- W1 current app: pass. The app's shell, page bar, filter line, buttons, fields, dialogs, menus, toast and tokens from origin/main 3180844c. No new colour.
- W1 every breakpoint: pass. 390, 820 and 1440 captured for every scene, and 360 checked for sideways scroll. R2 against R1, pixel by pixel: 72 of 135 pictures are identical. On every picture with a song page, the change starts at the Sung line and nothing above it moved, at 390, 820 and 1440. Nine other pictures differ by a few pixels of moving parts (the loading spinner, a menu or a sheet fading in) and look the same.
- W2 every surface: pass. Songs list, the song, edit, the sheets, the navigation on phone and desktop, the song sheet in a service. Song search and song line: unchanged, stated in A9, not drawn again.
- W3 no extra chrome: pass. No view switch, no Done, one-word buttons, create actions are rows with a muted plus, Archive has no confirm step, Combine shows only what differs.
- W4 v1 parity: pass, table above.
- W5 platform conventions: pass. Filters, the open song and Edit are in the address. Back steps through them. Sheets close back to their view. Native lists for keys.
- W6 live at a glance: pass. The live Runsheet tab is untouched and shows on Songs as on every screen. R3: an open service shows the Runsheet tab, marked, and live when it runs. Checked at 360 and 390: five tabs, no cut label, every tab at least 44 px, the roster number and the live dot inside the screen.
- W7 Favor's conventions: pass. MNL, BNE, SEL. 9AM. SAT blue and SUN red on the day word. Keys as Favor types them (Bb, F#m, Bb-B-C).
- W8 density: pass. 40 px table rows, 13 px cells, 52 px phone rows, 12 px secondary text.

## Decisions for the stamp
- G1 A song opens beside the list from 1180, as a page under it. Recommended: keep.
- G2 Archive acts at once with Undo, no confirm step. Recommended: keep.
- G3 "Missing" is a pick of one gap, not an "incomplete" mark, because 387 of 479 songs have no BPM. Recommended: keep.
- G4 The video sits last, under Lyrics, and the Watch on YouTube button leaves the song page. Recommended: keep. Say so if "below" meant under the facts.
- G5 Only the song's top bar turns dark green on desktop. The Songs list keeps the page bar that Home and Services have. If those turn green too, Songs follows.
- G6 Readers do not get the Archived list. Recommended: keep.
- G7 New in R2. The closed line also carries "last 6 Dec 2026", because it comes with the number at no extra cost. Where and in which key need one tap. Say so if the closed line should be the count alone.

## Rules for the build
- The library holds the original key only. A service key is never written from Songs except through Add to service, as issue 251 stores it.
- Combine and archive never change a service's rows. Nothing is deleted.
- Rights are checked on the server: edit for runsheet editors, combine, archive, restore and undo for admins.
- Where combine records and the archived state live in Rock is an engineering choice. A new attribute in production Rock needs its own approval first.

## Limits
- No physical phone and no screen reader run. Native lists are drawn by the device.
- The YouTube player is drawn, not loaded: the links are made up.
- The mock holds 38 songs, not 479. Paging or loading more for the full library is an engineering matter. The table design does not change.
- The service the history rows open is the app's fixture service, which does not show the added song.
- Mock code is not the implementation.
