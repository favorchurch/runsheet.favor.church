# Gold Stamp: issue 543 R1

- Status: GOLD STAMPED, 2026-12-26 10:48 Manila, all four parts A, B, C and D.
- Approver: rico-mode main, marathon mode. This is main's stamp, not Rico's own.
- Target: revision 1, sha256 of MANIFEST.sha256 = 220eef4a28ab2e13dbfb3d45d7cc8fe3362dba4ecb2c6cdf437f75a4b10c3fee, unchanged in commit 88513930 on design/543-four-additions. Later commits add the corrections as text, this record and HANDOFF.md, so the manifest there has another hash. No picture and no prototype file changed.
- Source of the stamp: rico-mode state/briefs/runsheet-four-additions-stamp-1226.md.
- Main looked at the overview pictures of all four parts at 390, of B, C and D at 1440, and at single scenes of A, B and D.

## Corrections that are part of the stamp, no new design revision
- S1 (A) The count at the last copy step adds up to the chosen rows, says what will really happen, and changes when a Replace box is ticked.
- S2 (B) The filter box has a small clear button while it holds text, 44 px to press.
- S3 (B, C) End times in the Services list all use the short form: "ends 11:46AM", "ends 1PM".
- S4 (C) Typing "global" finds every Global row, whatever its name.
- S5 (C) On a phone the runsheet header shows the full title and its time and date next to the Global mark. The room comes from the "Updated 9:46 AM" label.
- S6 (D) In the Table below 900 the prep line stands above the column header, as in Cards, and scrolls away with Key roles. From 900 the bottom bar stays as drawn.
- S7 The section "Where this meets Save and Cancel" is compared with the stamped 542 and corrected.

## Decisions given with the stamp
- D replaces A2, "Change start time", of the stamped 309 design: YES.
- The access change of part C: YES by rico-mode main, for exactly C1 to C5 in DESIGN.md. Viewing only, for people who may already see their campus's services. No editing, no creating, no preacher notes, no menu entry for new people, nothing for people who only see the one service they are rostered on. Each limit has a test. Undo: revert the PR, no data changes.

This is design approval only. It is not approval to merge or deploy. Final design acceptance of the built screens is a separate step.
