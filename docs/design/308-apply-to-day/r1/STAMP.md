# Runsheet 308 · GOLD STAMPED

Status: GOLD STAMPED. The build is a separate run, queued by the dispatcher.

- Stamped by rico-mode under Rico's marathon rule, 2026-12-22. This is not Rico's own stamp or words.
- Revision: R1. sha256 of MANIFEST.sha256 = 04154ae8a43a298f1e0bd895a49a50bd99d2839292c08b353e2ab2abf61b55a5
- Scope: the whole target in DESIGN.md. G1 accepted as drawn: added activities stay out and the sheet points to Copy rows.
- Reviewed by rico-mode from DESIGN.md and 12 of the 60 captures, phone and desktop, not a full click-through.
- Source of the stamp and its conditions: ~/Git/rico-mode/state/briefs/marathon-1221/marathon-autonomy-1222.md

## Correction to DESIGN.md, v1 parity
The row "Differing cells overwritten without a word" is wrong. It should read:

| Old view | This design |
|---|---|
| A differing cell is flagged and starts unticked (src/lib/runsheetPropagate.ts, `selected: isClean`) | Starts ticked, because Rico chose "all ticked". The "It will be replaced" note always shows before Apply |

DESIGN.md itself is unchanged, because it is a hashed file.

## Conditions for the build
1. As corrected above: start ticked, and always show the "It will be replaced" note before Apply.
2. List only services this person can edit, and only fields they can see there. The server checks both again on every write. No new permission.
3. Same campus and same day only. Grow course runsheets on other dates, which the old view also offered, are not part of this design.
4. A delete reads the target activity again right before it runs. If a co-editor holds any cell in it, it is refused and listed as left.
5. Prove on made-up data that version history in the other service brings back an overwritten value, a rename and a deleted activity.
6. An applied change does not raise a new offer in the target service for anyone.
7. Check the line and the sheet at 360, 390, 820 and 1440, with no sideways page scroll, and in Safari's engine (WebKit).

Commit the design folder in the first PR.

This file is not in MANIFEST.sha256. The status line in RECEIPT.md still reads AWAITING GOLD STAMP because that file is hashed. This file is the record of the stamp.
