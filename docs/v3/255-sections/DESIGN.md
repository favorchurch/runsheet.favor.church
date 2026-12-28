# Runsheet 255 · Section headings and song timing · R1

Designer: Opus 5.6. Status: AWAITING GOLD STAMP. Issue: favorchurch/runsheet.favor.church 255.

Note on this copy: the gold stamp (STAMP.md, 2026-12-22) is rico-mode's, given under Rico's marathon rule. It is not Rico's own stamp or words. Where a condition in STAMP.md differs from this file or a capture, the condition wins.

## Open it
- Scene list: https://osmanthus.taileb0cbd.ts.net:8255/ (tailnet only). "Try it" is the working prototype, the rest are fixed states.
- Local: http://127.0.0.1:8255. Restart from gold-stamp/studio with `DIST=.next-r1 <repo>/node_modules/.bin/next start -p 8255 -H 127.0.0.1`.
- Made-up data only. Nothing saves, nothing reaches Rock.

## Intent
- Issue 255 and its timing rules locked on 2026-12-17.
- Brief, 2026-12-22: Add row > Section, More > Convert to section, a new Sunday template and never a rename of Master.

## A1 The section row
- Timeline: a heading on the page ground (activities stay white) with an ink rule above it. Title 18px bold at the left edge. No start time. At least 44px tall.
- Its set time sits at the right, 13px muted: "Ends 9:15 AM" or "20 min". Nothing there when it has none.
- Songs that do not fill the set time: "3 min over" or "3 min free" follows in the warning colour. Editors only.
- A heading keeps its people and notes. It opens like an activity. With nothing in it, viewers get plain text, not a button.
- Bulk edit and Table: the same row on the sunk ground. No start time. Its set time is in Duration. Double-click it for Section timing.
- Compare: a heading band, with each service's set time under it when there is one. Headings are not counted in "3 of 15 activities differ".
- Counts everywhere are activities only. The Earlier band too. With Earlier hidden while live, the heading of the running section stays.

## A2 Timing rules
- A heading takes no time. Its section runs to the next heading, or to the end of the runsheet.
- No set time: activities follow each other.
- Ends at, or Length: the section ends when it says. What follows keeps its start, whether the songs run short or long. Section time is never added to song time.
- An overrun never pushes later cues by itself. The mismatch shows before saving and stays on the heading.

## A3 Add
- "Add activity" becomes "Add row" with two choices: Activity, Section. Timeline and Bulk edit.
- More on any row: Add section above. In the table menu: Insert section above.
- A new section is named "New section" with no set time. Its editor opens with two fields, Title and Timing. People and notes appear there only when the section holds some.

## A4 Convert to section
- More > Convert to section. In the table menu too. Nothing converts by its name.
- The sheet opens on "Ends at", with the end the row had. No set time and Length are one tap away.
- Rows right under it with no time are its songs. They share the row's minutes to start with, and each can be changed (5 or 3:17).
- When other activities follow the songs with no heading between, "Start the next section at MC1" is ticked, with a name to edit ("After Fast Songs"). Unticked, the section runs on and the sheet lists every activity in it.
- The bottom line says the total and what moves: "Activities total 15 min. Later activities keep their times." or "3 min over." or "MC2 and what follows start 3 min later, 9:41 AM."
- Converting a row with no songs under it must not move later cues by default (locked rule, 12-17). Open with "Ends at" on the row's own end (9:18 AM) and "Start the next section at Slow Songs" ticked, so nothing moves and the 3 min show as free. Unticking it still shows what moves before saving. (This is condition 1 of STAMP.md. It replaces R1's bullet "A row with no songs under it".)
- Undo in the toast puts everything back.

## A5 Change, revert, delete
- More > Section timing opens the same sheet. An end before the start, or minutes that are not minutes, cannot be saved.
- More > Convert to activity keeps its people and notes, at 0 min. The songs keep their own times. The toast says if anything moves, with Undo.
- Delete says "The activities under it stay." and what moves.

## A6 Sunday template
- A new template, "Sunday with sections", beside the current one in Templates. The current Sunday Service template keeps its name, content and default.
- Its songs: Angels Medley 5 min, The Joy 10 min, 10 min for each slow song. Fast Songs ends 9:15 AM. Slow Songs takes the time of its songs: 20 min for two, 30 min for three.
- Existing runsheets are not touched. It becomes the default only when a person ticks that in Template settings.

## v1 parity (W4)
The old view has no section rows. Song headings there are ordinary timed rows. Nothing is dropped.

## Pre-show checklist
- W1 current app: pass. Real workspace, table, compare, editor and tokens from origin/main dbdc739d (PROVENANCE.md).
- W1 every breakpoint: pass. 1440x900, 820x1180, 390x844 (98 files), and checks at 360.
- W2 every surface: pass. Timeline, Bulk edit, Table, Compare, editor, reordering, live, templates. PDF is a rule below, not drawn.
- W3 no extra chrome: pass. One sheet, one button, no Cancel. The timing shows only when set.
- W4 v1 parity: pass.
- W5 platform conventions: pass. Escape and Back close the sheet.
- W6 live at a glance: pass. Live mark untouched, the running section stays named.
- W7 Favor conventions: pass. Rundown rows keep the app's "9:15 AM".
- W8 density: pass. 44px headings, 13px secondary text.

## Decisions for the stamp
- G1 Template name: "Sunday with sections". Recommended: keep.
- G2 Who sees "3 min over": editors only. Recommended: keep. Viewers see the set time.
- G3 The next heading on convert: ticked by default. Without it "Fast Songs" would run to the end of the runsheet. Recommended: keep.

## Rules for the build
- The row type is stored, never guessed from the title. Where it is stored in Rock is an engineering choice and needs its own approval before any production Rock change.
- One convert is one version in history.
- PDF: a heading prints as a full-width line with its set time. Songs print with their own times.
- Classic views read the same rows. The build must show a section there without counting its time twice.
- Creating the template in production Rock is a separate approved step.

## Evidence
- evidence/checks.json: 56 browser checks, 0 failed. Includes the first cue after the block, before and after convert, overrun, undo, revert and delete.
- evidence/*.png: 98 captures named size-scene.

## Limits
- Headless Chromium only. No physical phone, no Safari, no screen reader run.
- The time field shows the browser's own format, "09:15 AM".
- Offline and failed saves use the app's current behaviour for row changes. Not drawn again.
- Rows in the fixture carry "Changed" notes from the app's own sample data.
- The studio needs the repo's node_modules and public folder. mock.patch holds the app edits.
- Mock code is not the implementation.
