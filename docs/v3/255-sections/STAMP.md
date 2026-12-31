# Runsheet 255 · GOLD STAMPED

Status: GOLD STAMPED. The build is its own run, queued by the dispatcher after runsheet 308.

- Stamped by rico-mode under Rico's marathon rule, 2026-12-22. This is not Rico's own stamp or words.
- Revision: R1. sha256 of MANIFEST.sha256 = 7ce8b1fa0a1b53f626e5b4a3502d3f0786d373bd22a9d5dff8c4563d50a06cd0
- Scope: the whole target in DESIGN.md. G1, G2 and G3 accepted as drawn.
- Reviewed by rico-mode from DESIGN.md, the issue's locked timing rules, checks.json and 20 of the 98 captures, not a full click-through.
- Source of the stamp and its conditions: ~/Git/rico-mode/state/briefs/marathon-1221/marathon-autonomy-1222.md, section "Runsheet 255"

Where a condition below differs from DESIGN.md or a capture, the condition wins. Condition 1 replaces the bullet "A row with no songs under it" in A4.

## Conditions for the build (as given)
1. Converting a row with no songs under it must not move later cues by default (locked rule, 12-17). As drawn, converting MC1 starts Slow Songs 3 min earlier. Instead open with "Ends at" on the row's own end (9:18 AM) and "Start the next section at Slow Songs" ticked, so nothing moves and the 3 min show as free. This replaces the "A row with no songs under it" bullet in A4. Unticking it still shows what moves before saving.
2. "Ends at" is stored relative to the runsheet's start, never as a clock time. The template used for 11AM or 4PM, a duplicated runsheet, a changed start time and 308's Apply all show the right end. Test each one.
3. When songs run over, their times overlap the next activity. The live mark moves to the next activity at that activity's planned start, and only one row is live at a time. If earlier edits push a section's start past its set end, show "N min over", keep later cues, and never show a negative length.
4. The sheet opens with keyboard focus on the selected timing option. The captures show the focus ring on "No set time" while "Ends at" or "Length" is selected.
5. Phone Compare is being rebuilt in runsheet 303. Fit the heading band to that layout once it lands, not to the R1 phone capture. Centre the heading text vertically in the Compare band.
6. Before choosing where the row type is stored, list everything that reads runsheet rows (Classic views, PDF, exports, offline copies, other apps) and show that none counts a section's time twice or drops the row type on save. The Rock storage change and creating the template in production each come to rico-mode as a packet first. Existing runsheets and the current Sunday Service template stay untouched.
7. PDF and Classic were not drawn. The independent visual review must include a render of each.
8. Check 360, 390, 820 and 1440 with no sideways page scroll, and in Safari's engine (WebKit).
Commit the design folder in the first PR. Its own run, queued by the dispatcher after runsheet 308.

This file is not in MANIFEST.sha256. RECEIPT.md still reads AWAITING GOLD STAMP because it is hashed. This file is the record of the stamp.
The R1 preview was stopped after the stamp. Restart command: DESIGN.md, "Open it".
