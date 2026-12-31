# Runsheet 308 · Apply saved changes to the day's other services · R1

Designer: Opus 5.6. Status: AWAITING GOLD STAMP. Issue: favorchurch/runsheet.favor.church 308.

## Open it
- Scene list: https://osmanthus.taileb0cbd.ts.net:8308/ (tailnet only). "Try it" is the working prototype, the rest are fixed states.
- Local: http://127.0.0.1:8308. Restart from gold-stamp/studio with `DIST=.next-r1 <repo>/node_modules/.bin/next start -p 8308 -H 127.0.0.1`.
- Made-up data only. Nothing saves, nothing reaches Rock.

## Intent
Rico, 2026-12-22 (option taken from the brief): one line under the workspace bar after a save, "Apply these changes to the 2 other services today? Review", then a sheet with a checkbox per change (edit, rename, delete) and per service, all ticked.

## A1 The line
- Inside the sticky header, directly under the workspace bar. 44px tall plus the header's rule. Ground: sunk. Text 13px (--t-s).
- Words: "Apply these changes to the 2 other services today?" then Review (underlined link) then X at the right edge.
- One change: "Apply this change". One other service: "to the 4PM service today". Another date: "on Dec 20" in place of "today".
- Under 600px the words "these changes" drop: "Apply to the 2 other services today?"
- Everything that sticks under the header moves down by 44px (--ws-apply).

## A2 When it shows
- After a confirmed save in Timeline, Bulk edit or Compare. Never while a save is pending or failed.
- Later saves join the same line. Putting a value back, or undoing a delete, takes that change off. An empty list removes the line.
- Not shown: view-only people, offline, templates, while reordering, a day with one service.
- Dismiss or Apply clears the list. The next save starts a new one with only that save.
- The list belongs to this person, this service and this visit. It is not shared with co-editors.

## A3 The sheet
- The app's own Dialog: centred from 600px, bottom sheet under 600px. Title "Apply to other services".
- First row: one checkbox per other service (11AM, 4PM). A running service carries "Live" in the accent, a finished one "Ended" muted.
- Then one row per change, in the order saved. Edit: activity, field, old value struck through, arrow, new value. An empty value reads "Blank". Rename: "Rename MC2 to MC2 and Offering". Delete: "Delete Just A Minute".
- Everything starts ticked, including Live and Ended services, as Rico asked.
- Notes under a change, only for ticked services: different value there ("4PM has “Blue wash, no haze”. It will be replaced.", warning colour), activity missing there, or already the same. A change no service can take is unticked and disabled.
- One button: "Apply 4 changes to 2 services". It counts what is ticked and possible. Disabled as "Apply" when nothing is. No Cancel: X, Escape, Back and outside click close it and keep the line.

## A4 States
| State | What shows |
|---|---|
| Reading the other services | Spinner, "Reading 11AM and 4PM", no button |
| Could not read them | "Could not read the other services. Nothing was changed." and Try again |
| Applying | Button busy, boxes locked, sheet cannot be closed |
| Applied | Sheet and line go. Toast "Applied to 11AM and 4PM." |
| Part failed | Sheet stays with only what is left, the reason in red, Try again. Closing keeps the line for that change |
| Long list | The list scrolls, the button stays in view |

## Behaviour rules for the build
- A change lands on the matching activity in the other service, by the matching the old view uses (src/lib/runsheetPropagate.ts). It writes the changed field only.
- The values are read again when the sheet opens, and each write uses the normal per-cell lock, so a co-editor's cell is refused and listed as left.
- Each other service gets its own version history entry, which is the way back after applying.
- The change is never applied before the button is pressed.

## v1 parity (W4)
| Old view | This design |
|---|---|
| Review panel after a batch save | Line after any save, then the sheet |
| One checkbox per change | Same, plus one per service |
| A differing cell is flagged and starts unticked (src/lib/runsheetPropagate.ts, `selected: isClean`) | Starts ticked, because Rico chose "all ticked". The "It will be replaced" note always shows before Apply |
| Unmatched activities skipped | Same, and named |
| Added rows also listed | Not listed (G1). The sheet says how many and points to Copy rows |

## Pre-show checklist
- W1 current app: pass. Real workspace, tokens and components from origin/main dbdc739d (PROVENANCE.md).
- W1 every breakpoint: pass. 20 scenes at 1440x900, 820x1180, 390x844 (60 files).
- W2 every surface: pass. Timeline, Bulk edit, Compare. Home has no editing, so no line.
- W3 no extra chrome: pass. One line only when there is something to apply, one button, no Cancel.
- W4 v1 parity: pass with G1 open.
- W5 platform conventions: pass. Escape and Back close the sheet, focus returns to Review.
- W6 live at a glance: pass. Header Live mark untouched, Live and Ended named in the sheet.
- W7 Favor conventions: pass. 11AM and 4PM style. The app's own "9:00 AM" headings are not changed here.
- W8 density: pass. 44px line, 13px secondary text.

## Decision for the stamp
- G1 Added activities. Rico's list is edit, rename and delete. The old view also offered added rows. R1 leaves them out and points to Copy rows. Recommended: keep R1 as drawn.

## Evidence
- evidence/checks.json: 47 browser checks, 0 failed. Real edits, rename, delete, undo, dismiss, apply, part failure, Escape, Back, focus, sticky header, 44px targets, contrast at all three sizes.
- evidence/*.png: 60 captures named size-scene.

## Limits
- Headless Chromium only. No physical phone, no Safari, no screen reader run.
- What the other services hold is made up per scene. In "Try it" they never differ.
- The "on Dec 20" scene has no 11AM and 4PM toggles in its bar, because the fixture has no named siblings on that date.
- The Sermon row keeps the fixture's own "Duration 42 min to 45 min" note beside the 50 min of this scene.
- The studio needs the repo's node_modules and public folder. mock.patch holds the app edits.
- Mock code is not the implementation.
