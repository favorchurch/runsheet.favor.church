# Runsheet Studio desktop workspace and tighter timeline: design coverage

Status: **GOLD STAMPED** (design approved by Rico; implementation handoff written: `HANDOFF.md`). Not yet implemented, reviewed or accepted.
Mission: favorchurch/runsheet.favor.church#330 (intent settled by Rico, Dec 20, 2026). Designer: Fable.
Product read at commit 30ab914, read-only. Nothing in the app, GitHub or any service was changed.

## Gold Stamp receipt

- Approver: Rico. Evidence: his message "Gold stamp this." at 2026-12-20 01:32 UTC (9:32 AM Manila), replying to a message that named Rev 1 and listed three designer calls for his OK.
- Approved with the target: right column 320px at 1180 to 1439px (400px from 1440); phone rows under 44px below the Default text size; Back also returning to compare from the current service's own column.
- Scope: the whole prototype as covered below. Out-of-scope stubs stay out of scope.
- Artifact: https://claude.ai/artifact/5eZtmN5MEbhkdEXnJ57unQ, version `1797730038-5b1c` ("Rev 1"). Source: `prototype/index.html` and `prototype/fonts/`.
- sha256 of the stamped `index.html`: `aa0be2adac8da9a79aa34e0b52682414399b0b0a840f6eb5edb9b69533950d2e`.
- Known limitation at the stamp: the prototype was never rendered in a browser here; Rico could view the artifact himself; no fresh-eyes visual review yet.
- Still Rico's, separately: final design acceptance of the built experience, merge, deploy.

## Artifact

- `prototype/index.html` (one file, inline CSS and JS; fonts from `prototype/fonts/`)
- sha256 of `index.html`: `aa0be2adac8da9a79aa34e0b52682414399b0b0a840f6eb5edb9b69533950d2e` (stamped). The pre-publish file was `f844e0bf...2b49`; the only difference is one `<meta name="claude:search">` tag added after `<title>`.
- Fonts copied unchanged from the repo's `public/fonts`: FavorSans.otf, FavorSans-Bold.otf, Favorvetica-Bold.otf, Inter-Medium.woff2, Inter-Bold.woff2.
- Open `index.html` in a browser. The dark strip on top is review tooling; the framed area is the design. "Spec and states" in the toolbar opens the engineer's spec and the control state matrix.

## Coverage map (viewport x state)

Every cell is reachable from the review toolbar. "yes" = designed and simulated.

| State | Desktop 1440 | Desktop 1280 | Desktop 1024 | Phone 390 |
|---|---|---|---|---|
| Two-bar header | yes | yes | yes | yes (as shipped) |
| Timeline, wide rows with notes column | yes | yes | yes | n/a (stacked row) |
| Right column open (Key roles, Preacher notes) | yes, 400px | yes, 320px | n/a (disclosures above timeline, as shipped) | n/a (disclosures) |
| Right column collapsed | yes | yes | n/a | n/a |
| Compare off / on | yes | yes | yes | yes |
| Compare heading with Edit icon | yes | yes | yes | yes |
| Journey compare > Edit > service > Back > same compare and scroll | yes | yes | yes | yes |
| Journey compare > activity time > that activity > Back > compare with "You were here" | yes | yes | yes | yes |
| Back from a service not opened from compare (today's target, Services stub) | yes | yes | yes | yes |
| Text size, all 7 steps (Smallest to Largest) | yes | yes | yes | yes |
| View: All, Platform, Band, Screens, Broadcast, Lighting, Audio | yes | yes | yes | yes |
| Planner / Viewer (read-only) | yes | yes | yes | yes |
| Loading skeleton / Empty | yes | yes | yes | yes |
| Expanded row (fields, Edit, Duplicate, Delete for planners) | yes | yes | yes | yes |
| Earlier band (past activities muted, collapsible) | yes | yes | yes | yes |
| Rail collapse (icon beside the logo) | yes | yes | yes | n/a |
| Hover, focus, pressed for Edit icon, details toggle, layout icons | Spec page matrix, plus live in the prototype |

Out of scope, shown only as stubs or toasts, with the reason "unchanged by this mission": Bulk edit and Table, the activity editor, Share sheet, More menu actions, reordering and swipe, the running-service read-first bar, offline and error states, Home, Roster and Services pages, compare table row spacing, and how the View filters compare.

## Design decisions under discretion

1. **Wide row = four columns** (time, activity, notes, chevron; notes 6fr to activity 5fr): the extra width goes to one new column, so the row keeps its existing left side and the chevron no longer floats far from the content.
2. **Notes column per View**: All shows MC talking points (2 lines) plus one muted line naming the teams that have notes; a team view shows that team's note (3 lines) or a dash. A producer sees where notes exist without opening the row.
3. **Sticky column label row** (Time, Activity, Notes or team name) on desktop only: names the new column and shows which View is on.
4. **Wide row rule is the timeline column's width (600px and up), not the viewport**: holds with the rail collapsed or the right column closed.
5. **Right column is 320px from 1180 to 1439 and 400px from 1440** (today 400px from 1180): at 1280 the timeline needs the 80px for the notes column.
6. **One collapse control, at the end of bar 2 above the column**; collapsed, it grows the label "Key roles 8 of 10" so the fill count stays visible and no extra strip is needed. Choice kept on the device.
7. **Bar heights 60 + 48px on desktop** (today one 70px row): calm, and the second bar is as short as its 40px buttons allow.
8. **Presence initials stay in bar 2** beside Timeline and Bulk edit, as on phones.
9. **Edit icon: 32px quiet button right beside the time**, muted pencil, 44px hit area, tooltip "Edit 4PM", name "Edit 4PM service"; the bordered "Open" box is removed and the time becomes a plain heading.
10. **Viewer sees the open-in icon** in the same place, "Open 4PM": never a pencil for someone who cannot edit.
11. **Back arrow uses real history when the service was opened from compare**; its tooltip and name become "Back to compare". Browser Back does the same thing.
12. **Return shows where you were**: scroll restored; if an activity's time was pressed, its band carries a 4px bar and "You were here" for 4 seconds plus a live-region line. No animation.
13. **The current service's own column also records history** (today it clears compare in place): one rule for every exit from compare.
14. **Row tightening**: no 64px minimum; padding 5/6/7/8/8/9/10px for Smallest to Largest (was 12px); tighter line heights. Two-line row: 64 > 37.5, 64 > 42, 64 > 48.6, 65.8 > 55.5, 71 > 60.4, 76.3 > 67.4, 86.7 > 79.3px.
15. **Phone rows under Default go below 44px tall** (37.5 to 48.6px): deliberate, the reader chose small text to see more; flagged for Rico.
16. **"Manila time" strip 36px** (was 48px): part of tightening the timeline.
17. **Return mark uses --accent-text, not --accent**: --accent on the sage ground is 2.89:1, under the 3:1 needed for a graphic.
18. **Compare on desktop**: full content width, 132px label column, two equal service columns, "This service" beside the current one's heading.

## Confirmed by Rico at the stamp (all three approved)

- Decision 5 (right column narrower at 1280) and decision 15 (rows under 44px at small sizes) change today's footprint more than the rest.
- Decision 13 goes one step past the written intent (own column also returns to compare).

## What was checked and what could not be verified

Checked by reading and by script (no browser):
- The script passes `node --check`. A node test rendered 9,408 toggle combinations (4 viewports x right column x compare x 7 sizes x 7 views x 2 roles x 3 data states x 2 services, with menus open) with balanced tags and no `undefined` or `NaN`.
- The journey was run in the test: compare on > Edit 4PM > history entry saved with service, toggles and scroll > Back restores compare; activity time > Back sets the "You were here" band; own column returns to compare; a service opened from Services goes Back to Services.
- Viewer output has no Edit label, no Saved status, no Bulk edit, no row actions, no Add activity.
- CSS braces and parentheses balance; every class the script emits has a rule.
- Contrast computed for 24 pairs (table in the Spec page); all text pairs are 5.4:1 or higher, icons and rings 5.4:1 or higher. One failing pair was found and fixed (decision 17).
- Row heights are computed from the CSS rules, not measured.

Not verified:
- **The prototype was not rendered in a browser** (none can be installed here). Layout, wrapping, font loading, tooltip placement, the scaled frame and scroll restore have not been seen on screen. No screenshots were taken before the stamp; the first rendered screenshots will come from the implementation review (`HANDOFF.md`, section 8), side by side with this prototype.
- Keyboard order and focus return after each simulated re-render were reasoned, not exercised.
- Icons are hand-drawn stand-ins in Heroicons outline style, except the pencil and open-in icons, which use the Heroicons paths from memory; production uses the real Heroicons.
- Fixture copy (activity names, notes, people) is invented and sanitized; real data lengths may wrap differently.
- No fresh-eyes visual review has happened.
