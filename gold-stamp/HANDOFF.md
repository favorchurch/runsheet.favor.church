# Build handoff · Runsheet Songs, the song manager (issue 669)

Written by the designer (Fable 5.2) after the Gold Stamp. This is one self-contained mission for the build.

## 1. Intent and stamp
- Intent, Rico, typed, 2026-12-31: "Runsheet songs, I want a song manager as well for runsheet. We had one in v1. /design-grilling then we gold stamp via fable after." The mission and its seven locked points are the body of issue 669.
- Added by Rico during the design: "I want Youtube embeds for those with youtube, but keep it below." The top bars dark green on desktop too, as on the phone. On revision 1: "Sung x times - make it expandable first, collapsed by default, loading in bg then load only when expanded".
- Gold Stamp: Rico, 2026-12-31, by 18:15 Manila, on revision 2: "Yes, Gold Stamp (Recommended)". The date on the closed Sung line: "Keep the date (Recommended)". The build: "Take it now (Recommended)". The full record is `gold-stamp/RECEIPT.md`.
- Stamped revision: R2. sha256 of `gold-stamp/MANIFEST.sha256` = `ff671a874e1a58e1c792e1cd373d091dcae68efa6b4f4d879bdd8b93ab2eb3e8`, commit `b156037979bba8b0f0f608d124f5f8dfc4ac9251`.
- Build from R3: R2 plus one correction of the prototype, the Runsheet tab on an open service (Rico, 2026-12-31: "Wait I'm on a live runsheet yet there's no runsheet tab"). No Songs screen changed. R3 hash: `6f2b9469c0fa6f905520f8cda4cf4fdafe6c17a37755842a761314f930b6cc7c` (164 files). Rico stamped R3 on 2026-12-31 (question card, 19:05 Manila): "Yes, stamp this version (Recommended)". R3 is commit `336429b2a8184f8f9e9fa8b48bf726431641195b`. The record is in `gold-stamp/RECEIPT.md`.

## 2. The design to build from
- Branch `design/669-song-manager`, its head. Commit `b156037979bba8b0f0f608d124f5f8dfc4ac9251` is R2 as stamped. Base: origin/main `3180844c`. The branch is not for merging.
- `gold-stamp/DESIGN.md`: the design in words, A1 to A9, the states, who sees what.
- `gold-stamp/evidence/`: 144 pictures, 48 scenes and steps, each at 390x844 (`phone-`), 820x1180 (`tablet-`) and 1440x900 (`desktop-`). These are the pixel target.
- `gold-stamp/studio`: the clickable prototype. `gold-stamp/tools`: the picture and check scripts. `gold-stamp/mock.patch`: every mock edit.
- Mock source: `src/v3/songs/Songs.tsx`, `library.css`, `data.ts`. Four small mock edits to existing files are in `mock.patch`. It shows the exact markup, class names, tokens and wording. It is not the implementation: it holds everything in memory and fakes loading with timers.

Open it:
- Running now, tailnet only: https://osmanthus.taileb0cbd.ts.net:8669/review . On the designer's Mac: http://127.0.0.1:8669/review . `/review` lists every scene. "Try it" is the working prototype per role (`?as=editor`, `?as=reader`, admin by default).
- From the branch: `cd gold-stamp/studio && DIST=.next-r1 <repo>/node_modules/.bin/next build && DIST=.next-r1 <repo>/node_modules/.bin/next start -p 8669 -H 127.0.0.1`, where `<repo>` is a checkout with dependencies installed. Then `node gold-stamp/tools/shot.mjs <out> gold-stamp/tools/full.json` for the pictures and `node gold-stamp/tools/checks.mjs` (`ENGINE=webkit` for WebKit) for the 69 behaviour checks.
- Limit: `studio/next.config.mjs` and the two tools name `/Users/rico/Git/runsheet.favor.church` as the place of `node_modules`. They are part of the stamped files and were left as they are. On another machine, run from a copy with that path changed.

## 3. Coverage map
| Job | Design | Scenes in /review | Pictures (`evidence/<size>-…`) |
|---|---|---|---|
| Songs as fourth destination, list, find, filters, sort | A1 | Try it, The library | `try-it--*`, `the-library--*`, `step--key-menu`, `around--services` |
| The Runsheet tab on an open service | A1, R3 | Services, then a service. `/services/501?live=1` for a running one | `around--service`, `around--service-live` |
| One song | A2 | One song | `one-song--a-song`, `--as-an-editor`, `--as-a-reader`, `--nothing-filled-in-not-sung`, `--long-title-many-themes`, `step--lyrics`, `step--song-video`, `step--more-menu` |
| Sung, the history | A3 | One song: Sung opened, number still loading, list loading, list did not load | `one-song--a-song` (closed), `one-song--history-open`, `one-song--sung-number-loading`, `one-song--history-loading`, `one-song--history-did-not-load` |
| Edit and New song | A4 | Edit and add | `edit-and-add--*`, `step--leave-with-changes` |
| Add to a service | A5 | Sheets: Add to a service | `sheets--add-to-a-service*`, `step--where-in-the-service`, `after--added` |
| Doubles and Combine, with Undo | A6 | The library: Doubles. Sheets: Combine | `the-library--doubles`, `sheets--combine-*`, `after--combined` |
| Archive and Restore | A7 | The library: Archived. One song: Archived song | `the-library--archived`, `one-song--archived-song`, `after--archived` |
| Reader, editor, admin | A8 | Try it, per role | `try-it--*`, `one-song--as-*` |
| Existing song screens | A9 | In a service | `in-a-service-existing-screens--*` |
| States | States | Loading, Could not load, No songs yet, Nothing found, Offline, live service | `the-library--loading`, `--could-not-load`, `--no-songs-yet`, `--nothing-found`, `--offline`, `--while-a-service-is-live`, `one-song--offline`, `edit-and-add--not-saved-press-save`, `--someone-else-changed-it-press-save`, `--check-before-saving` |

## 4. Acceptance: what it must look like
Pixel-perfect against the pictures at 390, 820 and 1440, with the same kind of data in the same state. No reinterpretation. Made-up names, titles and counts are fixture content. Structure, order, wording, type, colour, spacing and sizes are the design.
- V1 Navigation: Home, Roster, Services, Songs, with the music note icon. Rail from 900, bottom bar under it.
- V1a The five-tab rule (Rico, 17 Dec, issue 267, and the app's `AppShell.tsx` today). Under 900 the bar has four tabs: Home, Roster, Services, Songs. While a service is open, or one is running for the person's campus, it has five, Runsheet last. Inside an open service Runsheet is the marked tab, not Services. While that service is running the tab is the soft orange tile with the play icon and the dot. Back in Songs with no running service the fifth tab is gone. In the rail from 900 Runsheet is always the fifth link and is the marked one inside a service. Songs must not break any of this: adding the fourth destination changes only the column count (4, and 5 with Runsheet) and the width of the mark (25%, and 20%). At 360 and 390 with five tabs: no cut label, every tab at least 44 px, the roster number and the live dot readable.
- V2 List: a table from 600 with Title, Artist, Original key, BPM, Time, Themes, Last sung, Sung. 40 px rows, 13 px cells, only the column header stays while scrolling. From 600 to 1179, and while a song is open beside it, Time and Themes drop. Under 1180 the artist sits under the title. Under 600: two-line 52 px rows that touch the screen sides.
- V3 One song: its own page under 1180, a 400 px panel beside the list from 1180. Its top bar is dark green at every width and matches the service screen's bar of lane w15N:p3. Order: actions, facts, themes, chord sheets, Sung, Lyrics, Video, the small last line.
- V4 Words for keys: the library key is always "Original key" or "original G". The key of a service is "Key A", bold. The two never share a word or a weight.
- V5 Only the app's tokens and components (`src/v3/styles/tokens.css`, AppShell, PageHeader, Dialog, Menu, Button, fields, Note, Tag, Toast, MiniLoading, OfflineStrip, LeaveDialog, ConflictChoice, the Services filter line). No new colour, no new type size.
- V6 Nothing scrolls sideways at 360, 390, 820 or 1440, on any scene.
- V7 Favor's conventions: MNL, BNE, SEL. Times as 9AM. SAT blue and SUN red on the day word. Keys as Favor types them (Bb, F#m, Bb-B-C). Empty values are the app's muted dash.

## 5. Acceptance: what it must do
The 69 checks in `gold-stamp/tools/checks.mjs` name each behaviour and pass in Chromium and WebKit on the prototype. The build passes the same behaviours against test data.
- B1 Find, Key, Tempo, Theme, Sort, Missing, Doubles, Archived, the open song and Edit are in the address. Back steps through them and returns to the list with its filter kept. Sheets close back to their view.
- B2 Rights, checked on the server. Readers: find, filter, open, history, lyrics, video. Editors also: New song, Edit, Add to service, Missing, the Archived list. Admins also: Doubles, Combine, Archive, Restore, Undo combine. A control a person may not use is not drawn.
- B3 Sung is one closed line, closed each time a song is opened. The song page never waits for it. The number and the last date arrive in the background ("Sung" with a small spinner until then, "number not loaded" if it fails, and the line still opens). The list of services is requested only on the first opening, with "Loading services" or "Could not load where this song was sung." and Try again inside the line. Opening again does not request it twice. A song never sung and not planned reads "Not sung yet" with nothing to open.
- B4 Opened: the Last line, keys played with counts and the original marked, "Key not recorded for N older services", Coming before Past, campus words filter Past, five rows then "Show all N". A row opens its service.
- B5 Edit and New: Save is off until something changed. The bar says "One library: this changes the song for every campus." Checks: a title, BPM 30 to 300, CCLI digits, links start with https. A title already in the library is pointed out with "Open it". A pasted song splits into sections at Verse, Chorus, Bridge lines. A failed save keeps what was typed and Save becomes Try again. A change by someone else meanwhile shows both values to pick from. Leaving with changes asks, on Back, Cancel, the X and another song.
- B6 Add to a service: only coming services the person may edit, soonest first. The first free song row is chosen. A taken row says what it replaces and the button reads Replace. "Key for this service" starts on "Original, G". After Add: a toast with Undo, and the service is under Coming on the song.
- B7 Combine: the most sung song is kept by default. Only details that differ or that the kept song lacks are asked. The sheet says how many services move before anything happens. After it: a toast with Undo, and Undo stays on the kept song in More and in its last line. Undo puts every song and every service back.
- B8 Archive: at once, with an Undo toast and no confirm step. The song leaves the list and the song search of a service, stays readable where it was used, is listed under Archived, and has Restore for admins.
- B9 Offline: the app's strip, everything readable, every change control off with "Songs need a connection."
- B10 Keyboard: every control is reachable and shows the app's focus ring. The Sung line is a button with `aria-expanded`. Menus, dialogs and native key lists behave as elsewhere in the app.

## 6. Engineering scope
Yours to choose: architecture, components, data access, caching, paging, tests, performance. Inside these rules:
- R1 The library holds the original key only. A service key is written from Songs only through Add to service, in the way issue 251 stores it.
- R2 Nothing is ever deleted. Combine and archive never take a song out of a service, past or coming.
- R3 Rights are enforced on the server, not only by hiding controls.
- R4 The song page must not wait for usage. Usage for the list (Last sung, Sung) and for one song's number is read apart from the song itself. The service list of one song is read only when its line is opened.
- R5 The real library has 479 songs, 3 of them inactive, and 23 titles that appear more than once (53 songs). Only 92 have a BPM and 89 a time signature, so gaps are the normal case. The mock has 38 songs. How the full list loads is yours. The table design does not change.

What writes to production Rock. Today songs are read only (`rockSearchSongs`, `rockGetSongDetails`, content channel 18, facts and lyrics inside the item's Content). Every item below is a new write path to rock.favor.church and needs its own go-ahead before it runs against production. Build and prove each against preview Rock first.
- K1 Edit a song: changes the Title and Content of one song item. Shown to every campus at once.
- K2 New song: creates one song item.
- K3 Archive and Restore: changes the song's state. Production already has 3 inactive songs, so check whether that state is the one to use. A new attribute in production Rock needs its own approval first.
- K4 Combine: moves the song link of every service row that points at a double to the kept song, past and coming. It writes the chosen details to the kept song, takes the doubles out of the library and the search without deleting them, and stores a record of what moved so Undo can put every link back. This touches many services across campuses in one action, so it must either complete or leave nothing changed, and it must be repeatable after a failure. What a service shows stays: its title text, its key, its order. With 23 doubled titles, try the first real combine on one small group and check its services before the rest.
- K5 Undo combine: moves those links back and returns the doubles to the library.
- K6 Add to a service: writes one service row, the song link and the service key, through the existing service save path with its locks and conflict handling.
- Reads only: the list, find and filters, one song, the Sung number, the service list.

Read from the two builds beside this one. Do not design them again:
- Issue 251, the key per service (lane w15N:p2): where the service key is stored, the 28 keys (14 major, 14 minor) and their order, the wording "Key A · original G" and "Original key G", the field "Key for this service" with its first option "Original, G", and how an old "Title (Key)" cell is read as the key played. Songs uses all of these as 251 ships them. If 251's wording differs from the pictures, 251 wins and the designer is told.
- Issue 670, the service time tabs: the address of a service and how a service opens. A history row and the Add toast open a service at that address. Songs adds nothing to the tabs and the tabs add nothing to Songs.
- Lane w15N:p3, the dark green top bars on desktop: the song's top bar matches the service bar it ships. If Home and Services also turn green, the Songs list follows them.

Not in this design, do not build: chord chart editing or transposing, audio, importing from outside services, libraries per campus, set-list planning, deleting a song, any change to the song search in the editor and the table beyond leaving out archived and combined songs, any change to the song line under an activity.

## 7. When the build and the design disagree
Stop that slice, keep the evidence, and return it to the designer. A change to the stamped target needs a new Gold Stamp from Rico. Carry on with the parts that do not depend on it. Do not fill a design gap yourself and do not use the grilling sketches as a source.

## 8. Stopping point
Build on a branch from main and open the pull request. The stamp is a design approval. It does not allow merge, deploy or any write to production Rock. After the build: an independent check against these pictures at 390, 820 and 1440 with side-by-side shots, then Rico's final acceptance of the built screens.

## 9. Not verified by the designer
A physical phone, a screen reader, the real YouTube player (drawn in the mock), and the list at 479 songs.
