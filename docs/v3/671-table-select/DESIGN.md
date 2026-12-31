# Issue 671: Runsheet table, select many cells and format while typing

Revision R3, content hash e5130dbfc00f. Status: R2 (hash b07f1e7220f8, commit 6396a713) is GOLD STAMPED by Rico, see STAMP.md. R3 is R2 plus one correction about the colour swatches, and that correction AWAITS RICO'S STAMP. Base: branch feat/service-tabs-670 at ec0c0c82 (issue 670, PR 679, version 2.19.8), which holds origin/main up to 834d633d. Mission: https://github.com/favorchurch/runsheet.favor.church/issues/671. Source issues 375 and 525.

Open `evidence/R2-pictures-1440.jpg` and `evidence/R2-pictures-390.jpg` first. For R3: `evidence/r3/R3-swatches-390.jpg` and `evidence/r3/R3-swatches-1440.jpg`. The clickable version is described in PROVENANCE.md.

## Revisions

| Revision | Hash | Commit | What |
|---|---|---|---|
| R1 | 1a48c512349b | 4c6d5247 | First complete design. Rico, 2026-12-31 17:41: a change, no stamp. |
| R2 | b07f1e7220f8 | 6396a713 | The service times above the table are tabs. The rest of R1 stays. Stamped by Rico, 2026-12-31 18:41. |
| R3 | e5130dbfc00f | this commit | The colour swatches no longer lie on the selected words. The rest of R2 stays. Awaits Rico's stamp. |

### What R3 changes

Found by the build (lane w15N:pK, 2027-01-01). In R2 the swatches of Text colour and Highlight could lie on the selected words. No R2 picture shows it, because both swatch pictures stand at the end of the table. The clickable R2 did it in the middle of a table, on a phone and on a desktop (`evidence/r3/r2-390-gap-sermon.jpg`, `r2-1440-gapd-mc1.jpg`). That goes against part F, "It never covers the selected words".

- R3-1. Phone tools (part G). The swatches still open upwards from the cell bar. When they open, the table moves on until the last line of the selected words is 8px above them. It never moves so far that the first line of the selected words goes under the headings. It does not move back when the swatches close. At the end of the table, where it cannot move, the swatches may lie on the words. No new part on the screen.
- R3-2. Small bar (part F). The swatches open on the side of the bar away from the words: upwards when the bar is above the words, downwards when it is below them. Where that side has no room in the window they open on the other side.
- R3-3. A fault of the R2 prototype is fixed. In the first rows of a table that is not scrolled yet, the small bar lay on the column headings. It now goes below the words there, as part F already says.
- Nothing else moved. All 64 R2 captures are the same pixel for pixel in R3.

### What R2 changes

Rico on R1: "9am 11am etc should be like ordered tabs, active one light green. Don't use "with" so it doesn't look like compare. Make it look like tabs"

- R2-1. The bar above the table shows 9AM, 11AM, 4PM as tabs in time order, the open one light green, no "with". This is the control of issue 670, taken as that lane built it (commits b20fbe8c and ec0c0c82), not a second design. The prototype now runs on that branch, so the tabs, the dark top bars and the kept changes are the real ones.
- R2-2. Because issue 670 keeps unsaved changes when the editor goes to another service, a pasted name that is still to check waits with them. Back in that service the name is still asked and Save still waits (D15).
- R2-3. A fault of the R1 prototype is fixed: the note ("Activity names stay.") could sit on the Save bar when both appeared with the same change. It is placed again once the Save bar is there.
- Nothing else moved. Below the two top bars, 20 of the 22 R1 screens are the same pixel for pixel. The two that differ: the note of R2-3, and the paste into 4PM, where issue 670 keeps the table's scroll place across the switch.

## The design in one page

**A. A block of cells.** Drag across cells, Shift+click, or Shift+arrows. The block gets a 2px edge in the focus colour and a light fill. The cell it started from stays white with today's outline: typing still goes there. On touch, a selected cell has a round dot at two corners, and dragging a dot grows the block. Escape, a click elsewhere or an arrow key ends the block.

**B. What a block can do.** Copy, cut, paste, clear, and format every text cell in it. All from the keyboard (Ctrl or Cmd+C, X, V, Delete, Ctrl or Cmd+B, I, U) and from the block's menu: right-click, press and hold on touch, or Shift+F10. The menu is today's cell menu panel with one row under the tools: Clear. Fill down is left out.

**C. Names stay.** Clear and cut never empty an Activity cell: the name and its song stay, and a short note says so. A section's set time stays too.

**D. Paste.** A block pastes from the selected cell on, replacing what is there, as one step.
- Copied in Runsheet: people, formatting and songs with their key come back as they were.
- From Google Sheets, Excel or any text: names are matched against Rock. One exact match is that person. Anything else is asked: the cell shows the typed name with a question mark, a small list offers the matches, "Add as guest" and "Leave out", and Save waits ("1 to check") until every one is answered.
- What does not fit is said in a note at the block and never guessed: a column this service does not have, rows below the last activity, a duration that is not a time, a cell that takes no paste.

**E. Copy out.** A copied block reaches Sheets and Excel as plain rows and columns, with bold and lists kept. A duration is its number. People are names with commas. A song rides as a second line in the Activity cell, "Morning Mercies (G)".

**F. The small formatting bar.** While a cell is open and words are selected, a small bar appears beside the words: Bold, Text colour, Bulleted list, Numbered list, Attach link, then "..." for Italic, Underline, Strikethrough, Highlight, the three alignments and Clear formatting. It is gone when nothing is selected. It never covers the selected words, and it stays inside the table's room. Its swatches open on the side away from the words (R3).

**G. On a phone.** The same tools take the place of the cell's name and the three arrows in the cell bar above the keyboard, only while words are selected. Done stays where it is. The tools scroll sideways, first ones first. No extra row. When the swatches open, the table moves the selected words clear of them (R3).

**H. Attach link.** In the small bar and in the phone tools. It opens today's link field in the cell ("Paste a link, then Enter"). The link belongs to the cell, as today.

**I. View only.** Someone who may only read can select a cell or a block and copy it. Their menu has one entry: Copy. Nothing else responds.

**J. Undo.** Paste, cut, clear and a format of a block are each one step. Choosing who a name is, is its own step.

## Decisions the mission left open

| Code | Question | Decision | Why |
|---|---|---|---|
| D1 | How the block looks | 2px focus-colour edge, 11% focus-colour fill, first cell white | One colour already means "selected" in this table. The white cell shows where typing lands. |
| D2 | Changed cells inside a block | Keep their own ground, no fill on top | "Changed" reads the same selected or not. The edge still shows the block. |
| D3 | Copied block | Dashed edge until something is pasted or Escape | Same mark a copied cell has today. |
| D4 | The pinned Activity column | The block is drawn on each cell, so the pinned cells carry their part and other columns pass under it | Nothing floats over the table. |
| D5 | Scrolling while selecting | Dragging near an edge of the table's room moves the table on. Shift+Ctrl or Cmd+arrow goes to the edge. Ctrl or Cmd+A takes the whole table | Spreadsheet habit. |
| D6 | Section headings | A block passes over them. Their title and set time take no clear and no paste of a time | A heading is a row like the others to select, but its time is set in Section timing. |
| D7 | Hidden columns | The table has none: team views dim columns and never hide them. A block includes dimmed columns | Nothing is copied that is not on screen. |
| D8 | Phone | The whole of block selection, by two corner dots. Press and hold opens the block's menu | The table already takes pans and press and hold. Dots are how Sheets does it on touch. |
| D9 | A paste that is too wide or too long | What fits is pasted. The rest is left out and the note says how much | No silent loss, no new rows by surprise. |
| D10 | Another set of columns | Pasted from the column it came from, each column lands in its own column by name. A column this service lacks is left out and named. Started in another column, or from a spreadsheet, it goes by position | Copying 9AM to 4PM must not put Band notes under Screens. |
| D11 | Unclear names | Asked in place, right after the paste, first one opened for you. Paste is not blocked, Save is | Fast for the nine clear names, safe for the tenth. |
| D12 | What the bar holds first | Bold, Text colour, the two lists, Attach link | The five named in the mission. |
| D13 | Avoiding the words, the caret and the keyboard | Above the selection, 8px away. Below it when the headings are in the way. Hidden while the mouse is still dragging. On touch it is in the cell bar, so the phone's own Copy and Paste bubble stays free | |
| D14 | Enter, Tab and typing with a block selected | As with one cell today: the block ends, the key acts on the first cell | No new rules to learn. |
| D15 | A name still to check, when the editor goes to another service (R2) | It waits with that service's unsaved changes. The tab's unsaved mark covers it. Back there, the cell still shows the name with its question mark and Save still opens it first | Issue 670 keeps the changes, so the question must be kept too, or the name would be dropped without a word. |
| D16 | The copied block and the tabs (R2) | A block copied in one service can be pasted after a switch by tab. The dashed edge is not drawn again on return | The clipboard is what carries it. |

## Three points for Rico

- P1. A pasted row that falls below the last activity is left out and said. Paste does not create activities. The other way (a block with names adds activities) is possible later.
- P2. In a spreadsheet the song is a second line in the Activity cell. A separate Song column would not line up with the table.
- P3. On a phone the tools show only while words are selected, as decided. Starting a list or bold in an empty cell on a phone therefore still uses the cell menu or the header. If that hurts in use, the fix is to show the tools whenever a text cell is open on a phone.

## Where a decision of the mission was adjusted

None of the nine was changed. Two notes:
- Decision 7 says "attaching a link". The link in this app belongs to the cell, not to the selected words. The button attaches it to the cell, as "Attach link" does today.
- Today, cut or Delete on a single Activity cell opens it empty to be retyped. With decision 3, cut copies the name and leaves it. Delete on a single Activity cell still opens it empty, because that is one deliberate cell, not a block.

## Exact sizes and tokens

- Block edge: 2px, `--focus`. Fill: `--focus` at 11%. First cell: no fill, today's 2px outline. Copied: 2px dashed `--focus`.
- Corner dots (pointer: coarse): 14px circle, `--focus`, 2px `--surface` ring, 44px target, centred on the top left and bottom right corners. Shown when not editing. Hidden while a menu is open or the corner is scrolled out of the table's room.
- Block menu: the cell menu's panel (`.v3-bk-menu`, 228px). Strip: Cut, Copy, Paste, then the format tools when the block has text cells. One row: Clear. View only: one row, a copy icon and "Copy".
- Note: `--ink` ground, `--bg` text, 13px, radius `--r1`, max 320px, 6px under the block's bottom left cell, above the save bar. It leaves after 7 seconds or with the next action.
- Asked name in the cell: 1px dashed `--warn`, `--warn-soft` ground, `--warn` text, bold, the table's small text step, name then "?". List: the cell menu's panel and rows. First line "Who is Sam R.?" (a song: "Which song is ...?").
- Save bar while names wait: " · 1 to check" in `--warn` after the count. Save opens the first one instead of saving.
- Small bar: `--surface`, 1px `--rule-2`, radius `--r1` + `--s1`, the menu's shadow, padding `--s1`. Buttons 32px (`--s6`), 2px apart, icons 18px, letters 15px, pressed and hover `--sunk`, focus ring 2px `--focus`. A 1px `--rule` line before "...". The second row sits under a 1px `--rule` line. It does not follow the Runsheet text size.
- Phone tools: in the 52px cell bar. Buttons 44px (`--touch`), icons 20px, a soft end before Done while more tools are to the right. Swatches open upwards.
- Motion: none. Reduced motion needs nothing extra.

## Keyboard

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
| Alt+F10 | From selected words into the small bar. Arrows move along it. Escape goes back to the words |
| Ctrl or Cmd+Z | One step back, whatever the size of the block |

## States

| Thing | States drawn | Where |
|---|---|---|
| Block | one cell, many, over the pinned column, over a heading, scrolled sideways, copied, changed cells inside, smallest and largest text, table zoom 60% | evidence 1440-01, 1440-03a, cover/scrolled-side, checks/sections, checks/small and large, cover/zoom60 |
| Block menu | editor with text cells, editor without, view only, largest text | 1440-02, 390-02, 1440-11, 390-11, cover/390-menu-large |
| Paste | from Runsheet, from a spreadsheet, a name asked, answered, another set of columns, offline, nothing to paste | 1440-03b, 1440-04, 390-04, 1440-12, checks/offline |
| Clear | names stay, undo | 1440-05 |
| Small bar | first tools, more tools, swatches, link pressed, largest and smallest text, hidden when the words leave the room | 1440-07 to 10, cover/words-large, words-small, words-top |
| Phone tools | cell bar without words, with words, pressed, swatches, link field, largest and smallest text, 820 | 390-07b, 390-07, 390-09, 390-10, cover/390-words-large, words-small, cover/820-words |
| Locked while saving | every block action does nothing and the menu closes, as the cell menu does today | not drawn: no new look |
| Offline | A name this runsheet already holds is taken. Any other pasted name waits with "People search needs a connection." | checks/offline |
| Empty runsheet | Nothing to select | not drawn: no new look |
| Swatches and the selected words (R3) | phone tools in mid-table at 390 and 820, small bar in mid-table, small bar below the words in the first row, the two stamped swatch scenes unchanged | evidence/r3 |
| Service tabs (issue 670's control) | open, others, unsaved mark, with Undo on a phone, view only | single/1440-00-tabs, 390-00-tabs, 820-00-tabs, 1440-03b, 390-04, 1440-11, switch/ |
| Name to check after a switch | waits, still asked on return, Save opens it | single/1440-13-kept, switch/ |

## Room for the table (decision 8)

Measured in the prototype, today against the design (px of table under the headings, whole activities):

| State | Today | Design |
|---|---|---|
| 390 at rest | 573, 7 | 573, 7 |
| 820 at rest | 909, 11 | 909, 11 |
| 1440 at rest | 625, 8 | 625, 8 |
| 1440, cell open in the last row | 779, 10 | 779, 10 |
| 1440, words selected | | 779, 10 |
| 390, keyboard up, cell open | 449, 2 | 449, 2 |
| 390, keyboard up, words selected | | 449, 2 |

No fixed row is added. The small bar floats, and the phone tools use the cell bar that is there already.

## Checked

- 390 and 820 with touch, 1440 with mouse and keys, in headless Chromium. Smallest (-3) and largest (+3) text at 390 and 1440.
- The eight journeys of the index page, played by script with real key presses and a real clipboard: copy 9AM to 11AM and undo, spreadsheet paste with "Sam R." answered and two undos, clear and undo, Ctrl+B on 12 cells and undo, the small bar, more tools, swatches, link, view-only copy and a refused Delete, paste into 4PM.
- Shift+arrows, Shift+click, Ctrl+A, Shift+Cmd+arrow, Escape, an arrow ending the block, typing opening the first cell, Paste from the single cell menu, Alt+F10 into the bar and Escape back.
- R2: all of the above played again on the new base, 66 captures and checks, none failed. Added: paste with "Sam R." open, go to 11AM by its tab (nothing is asked, the 9AM tab carries the unsaved mark), come back (8 changes and the question are still there, Save opens the question, an answer settles it). Back returns to the service before. A view-only person switches by tab at 390.
- R3: the 66 captures and checks played again, none failed. 64 pictures compared with R2 by pixel, all the same. Eight new captures of the swatches (evidence/r3/gap.json): in none do the swatches lie on the selected words, at 390, 820 and 1440.
- No page errors in any capture. The page never scrolls sideways.
- Tabs, from issue 670's tokens: open tab, `--nav-bg` on `--ok-soft`, 11.7:1. Other tabs, `--nav-ink` on `--nav-cur`, 10.0:1.
- Contrast, computed from the tokens: block edge on white 6.4:1 and on the fill 5.4:1. Text on the fill 15.6:1, muted text 6.8:1. Asked name, `--warn` on `--warn-soft`, 5.8:1. Note, `--bg` on `--ink`, 15.7:1. Bar icons, `--ink` on white, 18.5:1.

## Not checked

- N1. A real phone and a real on-screen keyboard. The keyboard in the pictures is drawn. On iOS, pressing a swatch or the link field must not drop the keyboard: the build has to prove that on a phone.
- N2. Real touch: the corner dots and press and hold were driven by script, not by a finger.
- N3. Safari and Firefox.
- N4. A real paste from Google Sheets and Excel. The prototype reads the same two clipboard forms they write (text with tabs, and a table), but no file was copied from them.
- N5. A screen reader. The block's size is spoken through a live region; not listened to.
- N6. Pinch zoom, and table zoom other than 60%.
- N7. A very large paste (hundreds of rows) for speed.
- N8. The played key of issue 251: the prototype shows one key per song. (The tabs of issue 670 are in since R2.)
- N9. The tabs are issue 670's and still a draft PR. If that lane changes their look again, these pictures are behind it. The tabs are not part of what issue 671 builds.

## Pre-show checklist

Run again in full for R2. Run again for R3 on 2027-01-01: W1 the same base, and 390, 820 and 1440 captured again and compared with R2 by pixel, all 64 the same. W2 the same surfaces. W3 no new part on the screen. W4 nothing of today's table changes. W5 the table moving a line into view is what it does today for the caret. W6, W7, W8 untouched. The lines below are R2's and still hold.

- W1 current app: pass. The real table, header, tabs, cell menu, cell bar, editor and swatches from feat/service-tabs-670 at ec0c0c82, which holds main up to 834d633d. Five files carry mock edits (mock.patch).
- W1 breakpoints: pass. 390, 820, 1440 captured again and compared with R1 by pixel below the two top bars: only the two screens named under "What R2 changes" differ. Room for the table is the same number at every width.
- W2 surfaces: Table for editors and for view-only people. Cards has no cells and keeps its own editor bar. Compare and Home have no cell editing. Not included: selecting in Compare.
- W3 chrome: no new fixed row, no Done, no title on the menu, one-word labels (Clear, Copy). The note leaves by itself.
- W4 parity: see below.
- W5 conventions: spreadsheet keys, dashed copied edge, corner dots on touch, Escape, the phone's own text bubble left free. The tabs are links: the address follows the service and Back returns to the one before (checked).
- W6 state: unsaved count, changed marks and "to check" stay visible with a block selected.
- W7 Favor's conventions: no new times, places or names. The tabs read 9AM, 11AM, 4PM.
- W8 density: the block and the asked name follow the Runsheet text size and the table zoom. The small bar keeps a fixed size so it stays a target.

## What today's table does, and where it is now (W4)

| Today | Now |
|---|---|
| Click selects, double-click or F2 or typing opens, Enter moves down, Shift+Enter new line, Tab moves on | Same |
| Cell menu: Cut, Copy, Paste, format the whole cell, row actions | Same for one cell. Its Cut, Copy and Paste now use the same clipboard as a block, so a block can be pasted from it |
| Copied cell: dashed outline | Same mark, also around a block |
| Delete on a text or People cell empties it. On Activity or Duration it opens empty | Same for one cell. A block: text, people and durations are emptied, names stay |
| Cut on an Activity cell opened it empty | Cut copies the name and leaves it (decision 3) |
| Format tools and Attach link in the header while a text cell is open | Kept. The small bar adds them where the words are |
| Cell bar on touch: Previous, Next, Down, Done | Same. While words are selected its left part shows the tools |
| Paste of other text into People: "Copy a People cell to paste people here." | Replaced: names are matched, unclear ones asked |
| Undo and Redo, row drag, zoom and pin, section sheet, song picker, people picker | Untouched |
| View-only table: nothing selectable | A cell or a block can be selected and copied |
| "9AM with [11AM] [4PM]" opened Compare | Issue 670, not this design: the times are tabs that switch the service, and Compare is in the "..." menu |

## For the handoff (found while prototyping)

- H1. The draft's Undo joins writes that share a step name. A block needs one step across many activities. The prototype adds `setBlock` beside `setMany`.
- H2. The block is drawn with `::before` on the cells. `::after` is taken by the changed mark. No z-index on it, or cells scrolled under the pinned column draw over it.
- H3. Cells of the view-only table carry no `data-cell` today. They need one to be selected.
- H4. Song ids are numbers in the draft. The fixtures' songs use text ids.
- H5. The clipboard: `copy`, `cut` and `paste` events carry both forms without a permission prompt. The menu's Paste has to read the clipboard, which the browser may ask about or refuse. Then it pastes what was last copied here.
- H6. Formatting a block in the prototype runs each cell through a hidden editor, as the cell menu does for one cell. Toggles go one way for the whole block.
- H7. Tests at risk: clipboard, cellMenu, cellSelection, viewerTable, journeys, keyboardTop, the People paste hint.
- H8. Names still to check have to live with the service's draft (issue 670 keeps a draft per person and service in `src/v3/draft/kept.ts`), not with the screen. The prototype keeps them in a list per service beside the copied block.
- H9. The note is placed against the Save bar, which can mount with the same change. Place it again after that.
- H10. Build on top of issue 670. Its tabs find a switch by the address (`/services/<id>` or `?service=<id>`).
