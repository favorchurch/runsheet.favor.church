# Revision 6: what changed from revision 5

Base: Gold Stamped revision 5, `.scratch/runsheet-v3-design/prototype`, `sha256:d37432b18907977f2039ef1930b38fce6204652fe3bba6087da39bbbf66a765c`. Verified before copying and again after rendering. Not edited.
Also read, not edited: batch-create addition, `.scratch/runsheet-v3-batch-design/prototype`, `sha256:de00f9ba48c0facab59d8b5d853d960aec6c301a11f7afbc99e6f8dd3210f598`.
This copy: `.scratch/runsheet-v3-rev6-design/prototype`. Its hash is in RECEIPT.md.

## Scope asking for a Gold Stamp
SPEC.md section 13: one workspace per service, read-first while live, bulk edit on every width, team-aware bulk edit.

## Files changed
| File | Change |
|---|---|
| service.js | `Workspace` replaces `ServicePage` and the old Runsheet tab screen. New workspace bar, lifecycle tag, service picker. Edit gating in key roles, preacher notes, timeline. Grid rebuilt: fixed columns, time row, team classes, two footers, cell bar and simulated keyboard |
| screens.js | `Live()` removed. `RunsheetTab()` returns the same workspace. Default service for the tab |
| core.js | `cid`, `phase`, `readFirst`, `canEditNow`, `touchLike`. Render hooks for the grid |
| main.js | Routing reset of live editing, open at the time line, `liveEdit`, `gridMore`, `roInfo`, grid scroll sync, team column locate, cell bar. Every `S.route.id` now resolves through `cid()` so actions work from the Runsheet tab |
| overlays.js | Picker options, More menu under read-first, Account item on the Runsheet tab under 900, Restore gated, live region |
| manage.js | Taken from the batch-create addition (unstamped), with `cid()` |
| styles.css | Two appended blocks: the batch-create block as is, and "revision 6" |
| SPEC.md | Status, four amended lines in sections 1, 4 and 6, section 12 carried, new section 13 |
| renders/ | 76 new R6 renders. The 84 revision 5 screens rendered again on this code. D21 to D23 copied from revision 5 |

Not changed: data.js, icons.js, logo.js, signin.js, index.html, logo/, fonts/, options/. No new tokens, colours, type sizes or icons (the signal icon was already in the set).

## Screens that look different from revision 5
- Service workspace under 900: a second header row (the workspace bar) for planners.
- Runsheet tab: the workspace header replaces the "Runsheet" page title and the separate time picker button. Under 900, no logo or avatar there.
- A running service opened from Services is now read-first with the Earlier band and time line, and opens at the time line.
- Bulk edit: available under 900. Headers are 44px, Start and People carry "Auto" and "View only", pending and failed cells have a corner mark, the View button shows, focus ring wraps the cell.
- Any service opened from Services, Home, Roster or a link: the Runsheet tab is now the highlighted tab (was Services). Templates keep Services highlighted. Requested by Rico before the stamp.
- 900 to 1179: no icons in the Timeline / Bulk edit switch, no time in the sync chip.
Home, Roster, Services, sign-in, sheets, editor, reconciliation: unchanged.
