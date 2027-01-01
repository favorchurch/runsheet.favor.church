# Handoff: Runsheet table, select many cells and format while typing (#671)

Written by the designer of issue 671 for the people who build it. The design is in this folder. Nothing is built yet.

## 1. The stamp

- Design revision R2 is GOLD STAMPED by Rico on 2026-12-31 18:41 Manila: "Yes, Gold Stamp (Recommended)". Record: `STAMP.md` in this folder.
- Revision: content hash b07f1e7220f8, commit 6396a713, branch `design/671-table-select`, folder `docs/v3/671-table-select`.
- Scope of the stamp: the table only. The phone's bottom bar is the real app's, not the one in the pictures (section 9).
- Rico's answers with the stamp:
  - Pasted rows that fall below the last activity are left out and the editor is told. Paste never creates activities.
  - On a phone the format tools show only while words are selected.
  - The build may start: "Take it (Recommended)", once the service tabs were live. They are (PR 679, main 30cde616).
- Two wording changes were made after the stamp, K1 and K2 in section 13. They are rico-mode main's decisions, not Rico's stamp.
- A correction of the design, R3, is GOLD STAMPED by Rico on 2027-01-01 (card read 09:11 Manila): "Yes, Gold Stamp (Recommended)". The colour swatches must not lie on the selected words. Content hash e5130dbfc00f, commit abb28fe5. Section 14. It is part of the target. The target is R3: R2 plus that correction.

## 2. The intent, unchanged

Mission: https://github.com/favorchurch/runsheet.favor.church/issues/671. Source issues 375 and 525, background 520. Rico's nine decisions of 2026-12-31, word for word from the mission:

1. People can select a block of cells with the mouse (drag, or Shift and click) and with the keyboard (Shift and arrows), and see clearly what is selected.
2. On a selection these work: copy; paste a block of several rows and columns, also from Google Sheets or Excel, starting at the selected cell; clear and cut; format all selected text cells at once (bold, colour, alignment and the other text tools). Fill down was offered and not chosen: leave it out.
3. Clearing or cutting never removes the title of an activity, so no row loses its name by accident.
4. A block copied inside Runsheet brings the real person and the real song back when pasted, songs with their key. Text from elsewhere is matched by name. Anything that is not clear is shown to the editor before it is stored. Nothing is guessed silently.
5. A block copied from Runsheet arrives in Google Sheets or Excel as clean rows and columns.
6. While someone types in a cell and selects words, a small formatting bar appears next to those words with bold, colour, lists and link, and is gone when nothing is selected. On a phone it sits just above the keyboard. A bar fixed above the open cell, and a bar at the bottom of the screen, were offered and rejected.
7. Attaching a link is reachable from that small bar.
8. No new fixed row, and not fewer activities in view than today.
9. Every one of these actions is one step in Undo. People who may only read can select and copy, nothing else.

## 3. The target and how to open it

- `DESIGN.md`: the design in one page (A to J), decisions D1 to D16, sizes, keys, states, what was checked and what was not (N1 to N9).
- `evidence/R2-pictures-1440.jpg` and `evidence/R2-pictures-390.jpg`: the two sheets Rico looked at. `evidence/single`, `cover`, `checks`, `switch`: every screen on its own. `evidence/r3`: the swatches clear of the selected words, with the two before and after sheets Rico was sent for R3.
- `prototype/`: the clickable version, at R3 (commit abb28fe5). R2 as first stamped is commit 6396a713. `prototype/proto671/Proto671.tsx` and `proto671.css` hold the whole design. `prototype/mock.patch` holds the five small edits to the app's own files that let it run.
- Open it: follow "Rebuild" in `PROVENANCE.md`. Use main 30cde616 in step 1 in place of ec0c0c82: `src` and `public` are the same in both, checked with `git diff --quiet ec0c0c82 30cde616 -- src public`. Then http://127.0.0.1:8671/. The index page lists the journeys and has sample spreadsheet rows to copy. The address flags are in `PROVENANCE.md`.
- While the designer's session runs, the same prototype answers at port 8671 of the designer's machine inside the tailnet.
- The prototype code is a mock. It shows what the screen does, not how to build it. Production code is written fresh.

## 4. Coverage map

Widths 390 and 820 with touch, 1440 with mouse and keys. Text size smallest (-3) and largest (+3) at 390 and 1440. All names in the pictures are made up.

| Code | What | Pictures |
|---|---|---|
| C1 | Service tabs above the table (issue 670's control, on main) | single/1440-00-tabs, 820-00-tabs, 390-00-tabs |
| C2 | A block: selected, over the pinned column, on touch with corner dots | single/1440-01-block, 820-01-block, 390-01-block, cover/1440-scrolled-side |
| C3 | Block menu: editor, view only, largest text, 820 | single/1440-02-block-menu, 390-02-block-menu, 1440-11-reader, 390-11-reader, cover/390-menu-large, cover/820-menu |
| C4 | Copy in 9AM, paste in 11AM | single/1440-03-copy-other-service-a-copied, 1440-03-copy-other-service |
| C5 | Paste from a spreadsheet with one unclear name | single/1440-04-sheet-paste, 390-04-sheet-paste, cover/820-ask |
| C6 | Clear a block, names stay | single/1440-05-clear |
| C7 | Format a block | single/1440-06-block-bold |
| C8 | Small bar by selected words: first tools, more tools, swatches, link | single/1440-07-words, 1440-08-words-more, 1440-09-words-colour, 1440-10-link, cover/1440-words-keys, 1440-words-top, 1440-words-large, 1440-words-small |
| C9 | Phone tools above the keyboard: no words, words, swatches, link | single/390-07b-open-no-words, 390-07-words, 390-09-words-colour, 390-10-link, cover/390-words-large, 390-words-small, cover/820-words |
| C10 | Paste into a service with another set of columns | single/1440-12-other-columns |
| C11 | A name still to check waits across a tab switch | single/1440-13-kept, 1440-13a-other-tab, switch/1440-kept-check and its a, b, c, switch/390-viewer-switch |
| C12 | Section headings, offline, text sizes, table zoom 60% | checks/1440-sections, 1440-offline, 1440-small, 1440-large, 390-small, 390-large, cover/1440-zoom60 |
| C13 | Swatches clear of the selected words in the middle and at the start of a table (R3, section 14) | r3/390-gap-sermon, 390-gap-mc1, 820-gap-sermon, 1440-gapd-mc1, 1440-gapd-sermon, 1440-gapd-first |

Not drawn, because nothing new shows: the table locked while saving (every block action does nothing and the menu closes, as the cell menu does today) and an empty runsheet (nothing to select).

## 5. What to build

Letters match `DESIGN.md`.

**A. A block of cells.** Drag across cells, Shift+click, Shift+arrows. On touch: a selected cell shows a dot at its top left and bottom right corner, and dragging a dot grows the block. The cell the block started from stays white with today's outline, and typing still goes there. Escape, a click elsewhere or an arrow key ends the block. Dragging near an edge of the table's room moves the table on. A block passes over section headings and includes dimmed columns. Enter, Tab and typing act on the first cell as they do for one cell today, and the block ends.

**B. Block actions.** Copy, cut, paste, clear, and format every text cell in the block. From the keyboard (section 7) and from the block's menu: right-click, press and hold on touch, Shift+F10 or the Menu key. The menu is today's cell menu panel: the strip holds Cut, Copy, Paste, then the format tools when the block has text cells, and one row under it reads "Clear". No Fill down.

**C. Names stay.** Clear and cut empty text, people and durations. They never empty an Activity cell: the name and its song stay, and a note says "The activity name stays." (one) or "Activity names stay." (several). A section's title and set time stay too. Delete on one single Activity cell still opens it empty, as today.

**D. Paste.** From the selected cell on, replacing what is there, as one Undo step. A cell whose value would not change is not counted as a change. After the paste the pasted area is the block, and the copied mark is gone.
- D-1. Copied in Runsheet: people, formatting, the cell's link and songs with their key come back as they were (K2: a song that has only its library key has no key to carry). Pasted from the column it was copied from, each column lands in its own column by its name. A column this service does not have is left out and named. Started in another column, it goes by position.
- D-2. From Sheets, Excel or other text: by position. Activity cell: the first line is the name, a second line is a song, "Morning Mercies (G)". An empty name leaves the name as it is. Duration: read as a time, or left as it was. People: names split at commas, semicolons and line breaks. A name ending in "(guest)" is a guest. One exact match in Rock is that person. Anything else is asked. Song line: one song of exactly that title is that song, in the key typed. With no key typed, no key is stored for the service (K1, main's decision; R2 drew "or else its own"). Anything else is asked.
- D-3. Asked means: the cell shows the typed name with a question mark, the first one opens by itself, and a small list offers the matches, "Add as guest" (people only) and "Leave out". Save waits until every one is answered: the Save bar adds " · 1 to check", and pressing Save opens the first open one. Paste itself is never blocked.
- D-4. What does not fit is said in one note at the block, and nothing is guessed. The sentences are in section 6.
- D-5. A name still to check waits with its service's unsaved changes when the editor goes to another service by tab. The tab's unsaved mark covers it. Back there the cell still asks and Save still opens it first.
- D-6. Offline: a name this runsheet already holds as a person is taken. Any other name waits, and its list reads "People search needs a connection."

**E. Copy out.** The clipboard gets two forms at once: plain text with tabs and line breaks, and a table. In Sheets and Excel a block arrives as rows and columns, with bold and lists kept. A duration is its number, people are names with commas, a song is a second line of the Activity cell: "Morning Mercies (G)" when the service has its own key for it, "Morning Mercies" when the song has only its library key (K2, main's decision). A block copied in one service can be pasted after a switch by tab.

**F. The small formatting bar.** While a cell is open and words are selected, a bar appears beside the words: Bold, Text colour, Bulleted list, Numbered list, Attach link, then "..." for Italic, Underline, Strikethrough, Highlight, the three alignments and Clear formatting. Gone when nothing is selected. Above the words, 8px away. Below them when the headings are in the way. Hidden while the mouse is still dragging, and when the words leave the table's room. It never covers the selected words and stays inside the table's room. Alt+F10 goes from the words into the bar, arrows move along it, Escape goes back.

**G. On a phone.** While words are selected, the same tools take the place of the cell's name and the three arrows in the cell bar above the keyboard. Done stays where it is. The tools scroll sideways, first ones first. No extra row. Without selected words the cell bar is today's. The phone's own Copy and Paste bubble stays free.

**H. Attach link.** In the small bar and in the phone tools. It opens today's link field of the cell ("Paste a link, then Enter"). The link belongs to the cell, as today.

**I. View only.** Someone who may only read can select a cell or a block and copy it. Their menu has one entry, "Copy". Nothing else responds: no paste, no clear, no format, no cell opens.

**J. Undo.** Paste, cut, clear and a format of a block are each one step, whatever the size. Answering who a name is, is its own step.

## 6. Exact sizes, tokens and words

Sizes and tokens: the section "Exact sizes and tokens" of `DESIGN.md` is the list to build from, and `prototype/proto671/proto671.css` holds every value. The main ones:

- Block edge 2px `--focus`. Fill `--focus` at 11%. First cell: no fill, today's 2px outline. Changed cells inside a block keep their own ground. Copied block: 2px dashed `--focus` until something is pasted or Escape.
- Corner dots (coarse pointer): 14px circle, `--focus`, 2px `--surface` ring, 44px target, centred on the corners. Hidden while a menu is open, while editing, or when the corner is scrolled out of the table's room.
- Block menu: the cell menu's panel (`.v3-bk-menu`, 228px).
- Note: `--ink` ground, `--bg` text, 13px, radius `--r1`, at most 320px wide, 6px under the block's bottom left cell, above the Save bar. It leaves after 7 seconds or with the next action.
- Asked name in a cell: 1px dashed `--warn`, `--warn-soft` ground, `--warn` text, bold, the table's small text step.
- " · 1 to check" in the Save bar: `--warn`, after the count.
- Small bar: `--surface`, 1px `--rule-2`, radius `--r1` + `--s1`, the menu's shadow, padding `--s1`. Buttons 32px, 2px apart, icons 18px, letters 15px. Pressed and hover `--sunk`. Focus ring 2px `--focus`. A 1px `--rule` line before "...". The second row sits under a 1px `--rule` line. It keeps its size at every Runsheet text size.
- Phone tools: inside the 52px cell bar. Buttons 44px, icons 20px, a soft end before Done while more tools are to the right. Swatches open upwards.
- The block and the asked name follow the Runsheet text size and the table zoom.
- No motion.

Words on screen:

| Where | Words |
|---|---|
| Block menu row | Clear |
| View-only menu | Copy |
| Menu strip buttons | Cut, Copy, Paste |
| Note after clear or cut | "The activity name stays." / "Activity names stay." |
| Note, nothing on the clipboard | "Nothing to paste." |
| Note, a column this service lacks | "Band notes is not in this service. It was left out." / "A, B are not in this service. They were left out." |
| Note, too wide | "1 column did not fit to the right." / "2 columns did not fit to the right." |
| Note, too long | "1 row did not fit below the last activity." / "3 rows did not fit below the last activity." |
| Note, a duration that is no time | "1 duration was not a time. Left as it was." / "2 durations were not a time. Left as they were." |
| Note, a cell that takes no paste | "1 cell takes no paste. Left as it was." / "2 cells take no paste. Left as they were." |
| Asked cell | the typed name, then "?": "Sam R.?" |
| List, first line | "Who is Sam R.?" / "Which song is Even Here?" |
| List, no match | "No one of that name in Rock." / "No song of that name." |
| List, offline | "People search needs a connection." |
| List, song match | With a key typed, "Morning Mercies · Key G". With no key typed, "Morning Mercies · Original key G" (K1, main's decision; R2 drew "· Key G" for both) |
| List, last rows | "Add as guest" (people only, stores "Sam R. (guest)"), "Leave out" |
| Save bar | "8 changes not saved · 1 to check" |
| Small bar buttons | Bold, Text colour, Bulleted list, Numbered list, Attach link, More tools / Fewer tools, Italic, Underline, Strikethrough, Highlight, Align left, Align centre, Align right, Clear formatting |

Several notes of one paste join into one note, in the order of the table above.

Spoken names: the small bar "Format the selected words". The dots "Drag to change where the selection starts" and "Drag to change where the selection ends". The block menu "12 selected cells" (view only: "Selected cells"). The list "Choose for Sam R.". A polite status says the block's size when it changes, for example "3 rows by 4 columns selected", then the first and last cell by activity and column.

## 7. Keys

| Keys | Does |
|---|---|
| Shift+arrow | Grow or shrink the block |
| Shift+Ctrl or Cmd+arrow | To the edge of the table |
| Shift+click | Block from the selected cell to the clicked cell |
| Ctrl or Cmd+A | Whole table |
| Escape | End the block and the copied mark |
| Ctrl or Cmd+C, X, V | Copy, cut, paste |
| Delete, Backspace | Clear the block |
| Ctrl or Cmd+B, I, U | Format every text cell of the block. On, unless every cell has it already |
| Shift+F10, Menu key | The block's menu |
| Alt+F10 | From selected words into the small bar |
| Ctrl or Cmd+Z | One step back, whatever the size of the block |

Everything the table does today with one cell stays: click selects, double-click, F2 or typing opens, Enter moves down, Shift+Enter makes a new line, Tab moves on. The full list of what today's table does and where it is now is the table "What today's table does" in `DESIGN.md`.

## 8. What must be true when it is built

- AC1. At 390, 820 and 1440, with the same made-up data, each state of section 4 matches its picture: place, size, colour, type, spacing. Compare side by side or by image difference. The two top bars and the tabs are already on main and are not rebuilt. The six scenes of C13 (`evidence/r3`) count too, since Rico's stamp on R3.
- AC2. Room for the table is not smaller than today. Measured in the prototype, px of table under the headings and whole activities: 390 at rest 573 and 7. 820 at rest 909 and 11. 1440 at rest 625 and 8. 1440 with a cell open in the last row 779 and 10, the same with words selected. 390 with the keyboard up 449 and 2, the same with words selected. No fixed row is added anywhere.
- AC3. The seven journeys of the mission work by hand and in tests: copy a block from 9AM, go to 11AM by its tab, paste, people and songs are there, each song with its service key when it has one (K2), one Undo takes all of it back. Paste the sample rows from a spreadsheet, "Sam R." is asked, an answer writes it, Save waited until then. Clear a block, names and songs stay, one Undo restores. Ctrl or Cmd+B on a block makes every text cell bold, one Undo takes it back. On a phone with the keyboard up, select two words in the last row and make them bold without scrolling. Add a link the same way. A reader copies a block, and Delete does nothing.
- AC4. A block copied in Runsheet and pasted into Google Sheets and into Excel gives clean rows and columns. A block copied in Sheets and in Excel pastes into Runsheet. Both with real files: the design did not test that (N4).
- AC5. Nothing is stored in Rock before Save, and Save does not run while a name is still to check.
- AC6. The page never scrolls sideways, and no page error appears in any state.
- AC7. Contrast stays at or above what the design measured: block edge 6.4:1 on white and 5.4:1 on the fill, asked name 5.8:1, note 15.7:1.
- AC8. The build proves on real devices what the design could not (N1 to N7 of `DESIGN.md`): a real phone keyboard, where pressing a swatch or the link field must not drop the keyboard. Real finger touch on the dots and press and hold. Safari and Firefox. A screen reader. Pinch zoom and other table zooms. A paste of some hundred rows for speed.

## 9. The Runsheet tab

Rico's standing rule (2026-12-17, issue 267): while a service is open, the phone's bottom bar has a fourth tab, Runsheet, last in the row, and it is the marked one inside the service. While that service is running it has the live look (soft orange, dot, spoken "Runsheet, service is live"). The real app does this in `src/v3/shell/AppShell.tsx`.

The prototype's bottom bar shows three tabs with Services marked, because its made-up screen sets no open service for the shell. That is a gap of the prototype, not a design. The build changes nothing in the bottom bar or the rail. In the built screens the bar is the real one: Home, Roster, Services, Runsheet, with Runsheet marked. If issue 669 adds a Songs tab, the rule is the same: Runsheet is last and marked. The bar's height is the same with three or four tabs, so AC2 holds.

## 10. Not in this design

- Fill down (decided against).
- Paste that creates activities (Rico: leave out and say so).
- Selecting cells in Compare, Cards or Home. Cards keeps its own editor bar.
- The service tabs, the dark top bars and the keeping of unsaved changes across a switch: issue 670, already on main. This build uses them and does not change them.
- The key of a song per service: issue 251, in its own build. This design does not draw it: the song line inside a cell ("Morning Mercies Key G" in the pictures) is today's and follows issue 251 once that is live. What a copied song carries is K2 in section 13.
- The song manager: issue 669.
- Format tools on a phone while no words are selected. An empty cell still uses the cell menu or the header for a list or bold. If that hurts in use, it comes back to the designer.

## 11. For the engineers

You choose the architecture, the components, the data flow, the tests and how it performs, inside the repository's rules. These are findings from prototyping, not orders:

- H1. Undo joins writes that share a step name. A block needs one step across many activities. The prototype adds `setBlock` beside `setMany` in `src/v3/workspace/cardsDraft/useCardsDraft.tsx`.
- H2. The block is drawn on each cell with `::before`. `::after` is taken by the changed mark. No z-index on it, or cells scrolled under the pinned column draw over it.
- H3. Cells of the view-only table carry no `data-cell` today. They need one to be selected.
- H4. Song ids are numbers in the draft. The fixtures' songs use text ids.
- H5. `copy`, `cut` and `paste` events carry both clipboard forms without a permission prompt. The menu's Paste has to read the clipboard, which the browser may ask about or refuse. Then it pastes what was last copied here. In the prototype the table form carries the whole block as `data-runsheet` on the `table` element (`prototype/proto671/block.ts`). That is one way, not a rule. What must hold is section 5, D-1 and E.
- H6. Formatting a block in the prototype runs each cell through a hidden editor, as the cell menu does for one cell. A toggle goes one way for the whole block.
- H7. Tests at risk in `src/v3/bulk/__tests__`: clipboard, cellMenu, cellSelection, viewerTable, journeys, keyboardTop, and the People paste hint ("Copy a People cell to paste people here."), which this design replaces. Issue 531 says the bulk edit picture test already differs from its stamped design on main.
- H8. Names still to check have to live with the service's kept draft (`src/v3/draft/kept.ts`), not with the screen, or they are lost on a tab switch.
- H9. The note is placed against the Save bar, which can mount with the same change. Place it again once the bar is there.
- H10. The tabs find a switch by the address (`/services/<id>` or `?service=<id>`).
- H11. Names are matched in the prototype against a made-up list in the browser. The build asks Rock through the people search and the song library the table's pickers already use. Matching reads Rock. It writes nothing there.
- H12. Today's single-cell Cut, Copy and Paste of the cell menu use the same clipboard as a block after this, so a block can be pasted from the single cell menu.

## 12. Rules for the build

- Reproduce the stamped target exactly at the same widths, data and states. No new look, no different wording, no extra control.
- If something cannot be matched, or the design collides with a technical or accessibility need: stop that part, write down what you found with a picture, and bring it to the designer. A corrected design needs a new stamp from Rico before the target changes. Go on with the parts that do not depend on it.
- Do not fill a design gap yourself. Ask the designer.
- Base: main 30cde616 or later.
- Review by someone other than the author: code review for correctness, permissions and tests, and a visual review of the real screens against the pictures.
- The designer then does the built check against this folder. After that Rico looks at the built screens himself. Final acceptance is his and names the reviewed commit.
- The stamp is design approval. Merge and deploy follow the repository's own rules and are not granted here.

## 13. Changes after the stamp (rico-mode main's decisions, not Rico's stamp)

Asked for by the build of issue 671 (lane w15N:pK) and decided by rico-mode main on 2027-01-01. Main based both on Rico's words about issue 251 (2026-12-31): "I know original key is Ab, but that shouldn't be the one being broadcasted but the *actual* key during the service." Rico did not answer these two questions himself. Main lists them for him. Until he answers, they stand as main's decisions, and the stamped R2 files (`DESIGN.md`, the prototype, `evidence/journeys.json`) still show the earlier wording.

- K1. A pasted song with no key typed stores no key for the service. It is not given the library key as if it were the key played. In the list that asks which song is meant, a song reads "Morning Mercies · Original key G" when no key was typed, and "Morning Mercies · Key G" when the key was typed. Changes D-2 of section 5 and the row "List, song match" of section 6.
  - With a key typed, the key after "Key" is the typed one, the key that will be stored. A song without a typed key shows "Original key". Confirmed by main on 2027-01-01, as main's decision like K1 and K2.
- K2. A song that has only its library key is copied out without a key. The second line of the Activity cell is then "Morning Mercies", not "Morning Mercies (G)". A song with a key of its own in that service is copied with it: "Morning Mercies (G)". The same holds for a block pasted back into Runsheet: only a service's own key travels. Changes E and D-1 of section 5 and the note on issue 251 in section 10.

Pictures: no picture of an app screen shows either case. No pasted song is asked in any of them, and what is copied to a spreadsheet is not on screen. Three places in the stamped files mention the earlier wording and are not screens to match: the sentence "both songs with their key arrive" on the prototype's index page (`evidence/checks/1440-index.jpg`), the copied text in `evidence/journeys.json` ("Morning Mercies (G)"), and part E of `DESIGN.md`. The song line "Morning Mercies Key G" inside the cells of the pictures is today's table and follows issue 251, not this design.

## 14. R3: the swatches and the selected words (GOLD STAMPED by Rico 2027-01-01, part of the target)

The build (lane w15N:pK) found a gap on 2027-01-01. On a phone the open cell often stands right above the cell bar, and then the swatches of Text colour and Highlight, which open upwards, lie on the selected words. The stamped pictures do not show it, because 390-07-words and 390-09-words-colour stand at the end of the table. The designer checked the stamped prototype: it does the same in the middle of a table, on a phone and also on a desktop, where the swatches open downwards from the small bar onto the words. That goes against part F ("never covers the selected words") and against the reason for the design, to format words where you see them.

The correction is revision R3, content hash e5130dbfc00f, commit abb28fe5. It changes behaviour Rico stamped in the clickable R2, so it needed his stamp for this part. It went to him through rico-mode main, and he stamped it on 2027-01-01: "Yes, Gold Stamp (Recommended)" (`STAMP.md`, "Gold Stamp on R3"). Build R3-1, R3-2 and R3-3 as written here.

- R3-1. Phone tools (G), every width that uses the cell bar. The swatches still open upwards from the cell bar. When they open, the table moves on until the last line of the selected words is 8px above the swatches. It never moves so far that the first line of the selected words goes under the headings. It does not move back when the swatches close. At the end of the table, where it cannot move further, the swatches may lie on the words. No new part on the screen, no motion. The table's own rule that keeps the caret's line in view (`src/v3/bulk/caretInView.ts`, 8px) is the same kind of move, with the top of the swatches as the lower edge.
- R3-2. Small bar (F). The swatches open on the side of the bar away from the words: upwards when the bar is above the words, downwards when the bar is below them. Where that side has no room in the window they open on the other side. They keep their place against the button: 4px from it.
- R3-3. Not a change, a reminder: the small bar goes below the words when the headings are in the way, also in the first rows of a table that is not scrolled yet. The R2 prototype got that wrong there.

Pictures, in `evidence/r3`: `R3-swatches-390.jpg` and `R3-swatches-1440.jpg` show before and after. Singles: `390-gap-sermon`, `390-gap-mc1`, `820-gap-sermon`, `1440-gapd-mc1`, `1440-gapd-sermon`, `1440-gapd-first`. The stamped swatch scenes are unchanged: `390-stamped-09` and `1440-stamped-09` equal R2's pictures pixel for pixel, and so do all 64 R2 captures.

This section is part of the target, and AC1 has these scenes (C13 in section 4). The attach-link field is not touched by this: it opens in the cell, as stamped, and while it is open the words that were selected are not highlighted. Main passed that on with the stamp: the link field stays as stamped, without highlight.
