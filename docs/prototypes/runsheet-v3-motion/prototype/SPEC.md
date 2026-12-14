# Runsheet V3 design specification

Status: revision 6, AWAITING GOLD STAMP. Design only. Nothing here is implemented in the application.

Revision 6 extends the Gold Stamped revision 5 (`sha256:d37432b1…a765c`). What changed is in section 13 and in `CHANGES-vs-rev5.md`. Where sections 1 to 11 and section 13 disagree, section 13 is the design.

Original intent: `~/.claude/skills/rico-mode/state/briefs/runsheet-v3-gold-stamp.md` (mission pasted by Rico, 2026-12-13). Product decision map: runsheet.favor.church issue 143.

## 1. How to open

```
cd .scratch/runsheet-v3-rev6-design/prototype
python3 -m http.server 4175 --bind 127.0.0.1
open http://127.0.0.1:4175/index.html
```

- Tap the avatar (phone) or your name (desktop rail) to open Account. The dashed "Prototype controls" block there switches persona, connection, clock, screen state and failure scenarios. It is not part of the design.
- Any state is linkable: `index.html?role=<both|planner|volunteer|viewer>&net=<online|offline>&state=<ok|loading|empty|error|unauthorized>&clock=<before|during|after>&reconnect=<clean|conflicts|access>&savefail=1&respfail=1&gate=<out|failed|ineligible>&do=<action:arg;action:arg>#/<home|roster|services|service/ID|runsheet|signin>`. The render list in section 9 gives the exact query for each reference render.
- All data is fictional. The clock is fixed at Sunday 13 December 2026 so renders are reproducible.

## 2. Design brief

- Purpose: prepare and run church services, and show volunteers when and where they serve.
- Users and devices: volunteers on phones. Planners on phones and laptops, including during a service.
- Next action per screen: respond to an assignment (volunteer Home, Roster), open the next service (planner Home), read the flow (Service, Runsheet tab).
- Density: medium. The timeline is the densest screen and stays scannable at one row per activity.
- Motion: hover, press and disclosure only (120 to 220 ms, ease-out). One 1.6 s tint when a remote change lands. All motion stops under reduced motion.

## 3. Tokens (source: `styles.css` `:root`)

Scheme: "Green room", picked by Rico on 2026-12-13 from four options (kept in `options/`). Ink, white surface, orange accent and semantic colours are Favor 2026 tokens. The sage ground and deep green navigation are Runsheet's own, from Favor's sage family.

| Token | Value | Use |
|---|---|---|
| --bg | #e8eee5 | page ground, sheets |
| --sunk | #d8e2d4 | hover, selected, quiet notes, grid header |
| --surface | #ffffff | inputs, list panels on desktop, popovers, cards |
| --ink | #121411 | text, strong rules, primary button fill |
| --muted | #485347 | secondary text, quiet (muted) activities. 6.8:1 on ground |
| --rule / --rule-2 | #c6d1c1 / #8e9c88 | hairlines / input borders |
| --accent | #f45500 | change dot, current-nav marker only. Never a button fill |
| --accent-text | #a53400 | change text. 4.5:1 or better on ground and sunk |
| --link | #005f79 | links |
| --focus | #005eb8 | 3px focus ring, 2px offset (#9cc8ff on the green chrome) |
| --ok / --warn / --bad | #24583f / #8a4b00 / #a8261c | status text, always with an icon and a word |
| --ok-soft / --warn-soft / --bad-soft | #d3e6da / #ffeacc / #fde3df | note backgrounds |
| --nav-bg / --nav-ink / --nav-muted / --nav-cur | #18291f / #eef3ea / #a7b9a8 / #284033 | rail, tab bar, top bar under 900 |

- Type: Favorvetica Bold for page titles (h1) and date numerals only. Favor Sans 400/700 for everything else. Sizes 12 (tab labels only), 13, 15, 16, 18, 22, 28, 36. Tabular numerals everywhere.
- Spacing: 4, 8, 12, 16, 24, 32, 48. Radius: 6 controls, 12 surfaces, round for avatars and the floating view selector.
- Icons: Heroicons 24 outline, 1.5 stroke (the set the app already ships). Icons carry a text label except close, back, more and stepper, which have an accessible name.
- Contrast: every text pair was computed, minimum 4.5:1. Lowest pair is accent text on sunk.

## 4. Layout and responsive rules

| Width | Navigation | Content |
|---|---|---|
| under 600 | bottom tab bar, 60px + safe area | one column, 16px gutters. Lists run edge to edge. Sheets rise from the bottom. Editor is full screen |
| 600 to 899 | bottom tab bar | one column, max 720 centered. Sheets become centered dialogs (520 or 760 wide). Editor is a 480 right drawer with scrim. Row actions move to the right of the row when the list is 600 or wider |
| 900 to 1179 | left rail 240, or 72 when collapsed | Home and Roster become two columns (main + 360 side). Service: timeline only, key roles as disclosures, editor as a 440 right drawer. Bulk edit available |
| 1180 and up | left rail 240, or 72 when collapsed | Service and the Runsheet tab: timeline + 400 context column (key roles, preacher notes, recent changes). Editing replaces the context column. Share button joins the header |

- No sideways page scroll from 320 up (checked at 320, 390, 768, 1024, 1440). The bulk grid scrolls inside its own frame.
- Touch targets are 44px or larger everywhere. Bulk grid cells are 44px under 900 and on any touch screen, and 40px only at 900 and up with a mouse or trackpad (revision 6).
- Top bar under 900 (revision 5): the page header (logo, title, sub line, header control, avatar) and the service header are deep green (--nav-bg) edge to edge, matching the tab bar, with a 1px --nav-rule bottom edge. Text is --nav-ink, the sub line is --nav-muted, buttons are outlined in --nav-ink with --nav-cur on hover, the avatar is a --nav-ink disc with deep green initials, and the focus ring is #9cc8ff. Sync states in the service header use on-dark colours: warning #ffc46b, failure #ffb4a8. The offline and alert strips under the bar keep their own colours. At 900 and up the rail carries the green and both headers stay on the sage ground.
- The service header is sticky. The view selector floats bottom-center of the timeline column on every width.

## 5. Navigation and roles

Desktop sidebar: a collapse button sits beside the logo. Collapsed, the rail is 72 wide and shows the logo, the four destination icons (labels kept for screen readers and as tooltips), the Roster count and the account avatar. The expand button folds into the logo, as ChatGPT does: on pointer hover or keyboard focus the logo fades out and the sidebar icon fades in at the same spot, and a click, tap or Enter there expands the rail. Motion: the rail width animates over 240ms and labels fade over 160ms, both with the product ease curve, and icons do not move sideways. Reduced motion: no animation. The button states "Collapse sidebar" or "Expand sidebar" and keeps focus when toggled. The sidebar icon is drawn to match the Heroicons outline set, which has no sidebar glyph.

Four destinations for everyone: Home, Roster, Services, Runsheet (Rico renamed Calendar to Roster and Live to Runsheet on 2026-12-13). Roster carries a count of assignments that need a response.

| Persona (prototype) | Home order | Services | Service workspace |
|---|---|---|---|
| Planner who also serves (Mara, Manila + Brisbane) | phone: serving strip, then Services you plan. desktop: planning main, serving side | campus switcher, New service, archived toggle, templates | edit, bulk edit, history, duplicate, compare, copy changes, delete, preacher notes when entitled |
| Planner, no assignments (Dan, Brisbane) | Services you plan, then empty serving | single campus label | same, with "Not linked to Rock" role states |
| Volunteer (Bea) | Your serving first, then changes, then Services you can view | list only | read only. No edit controls rendered. Share and Export PDF only |
| View only (Jun) | empty serving, changes, Services you can view | list only | read only |

- Controls a user cannot use are not rendered. Kids and Grow runsheets are not listed for people outside those teams, and a direct link shows the No access screen.
- The old "Volunteer Portal" landing is replaced by Home and Roster.
- Logo: supplied by Rico (option K, "diamond modules": three stacked sheets in orange, sage and deep green with an orange diamond). Files: `logo/runsheet-icon.svg` (icon, also the favicon) and `logo/runsheet-lockup.svg` (icon over wordmark). Use: the icon sits top left. In the deep green rail (900 and up) it has no tile and its front sheet is light green (`logo/runsheet-icon-on-dark.svg`), per Rico. Beside the page title on phone and tablet it sits on the dark top bar and uses the same on-dark version (revision 5). The favicon and app icon are the on-dark version on a deep green rounded square. The full lockup is on sign-in. The original colours are used only on light grounds (sign-in). The earlier stencil R is kept only in `logo/superseded/`.
- Sign-in: a sage brand panel with the full lockup, plus one action. States: signed out, opening sign-in, offline, access check failed (retry), no access (ineligible).

## 6. Screens and behaviour

### Home
- Next assignment: date and time, status tag, service, role and team, call time, place. One primary action: Accept when a response is needed, otherwise Open runsheet when one exists and the user may view it.
- "Needs your response" rows carry Accept and Decline. "Changed since you last looked" lists services with unseen changes.

### New service, new schedule and templates (added in revision 3)
Goal: a planner can go from nothing to a planned service without leaving Runsheet.

New service (Services, "New service"):
- Fields in order: Start from (a template or "Empty runsheet"), Campus, Type (Sunday services, Youth services, Kids services, Events), Date (any date), Schedule.
- Schedule lists the Rock schedules for that campus, type and date as radio options. The last option is always "New schedule" ("Not in Rock yet. Add it here."). When Rock has none for the date, a line says so and "New schedule" is the only option.
- "New schedule" opens an inline form that follows the RSVP app's schedule form so the two apps read the same: Schedule name, Repeats (One time / Weekly), Starts, Ends, and for Weekly: On these days (SU to SA) and Last date (optional, "Leave empty to repeat with no end date"). It shows the campus time zone line ("Times are in Asia/Manila, the campus time zone, whatever your device says.") and a Next dates preview.
- A note states the consequence before saving: the schedule is added to Rock under the chosen type and campus, and other Favor apps that read Rock schedules (such as RSVP) will see it. For Weekly, the runsheet is created for the first date only.
- The primary button reads "Create runsheet", or "Create schedule and runsheet" when a new schedule is being added. While saving it reads "Creating in Rock" and is disabled.
- Validation, inline under the field: no schedule chosen; schedule name empty; start or end time missing; "End time must be after start time."; Weekly with no day chosen.
- Failure: if Rock does not accept the schedule, nothing is created, the sheet stays open with an alert at the top and the entries are kept.
- Offline: existing schedules can still be chosen only if already loaded; "New schedule" needs a connection and the primary button is disabled.
- No permission to add schedules: the "New schedule" option is replaced by "To plan a service that is not in Rock yet, ask a Rock administrator to add its schedule."

Templates (Services, "Templates" section, planners only):
- The section header has "New template". Each row shows name, type, activity count, last update and whether it is the default for new runsheets of its type. Opening a row opens the template in the same timeline and bulk editor as a service.
- New template: Name, Campus, Type, Start from (Empty template, a copy of another template, or a copy of a service; a service copy keeps activities, durations and team notes and leaves out people, songs and preacher notes), and "Default for new <type> runsheets at <campus>".
- In a template, the More menu has Template settings (rename, change type, set as default), Duplicate template and Delete template (confirmed; says what happens when the deleted template was the default). Campus cannot be changed after creation.
- Several templates per campus are allowed, one default per campus and type. Empty state when a campus has none.

Functionality this implies for engineering (not designed here, to be settled in the implementation mission):
- F1. Writing a Rock Schedule from Runsheet. RSVP creates a Schedule (Name, IsActive, IsPublic, iCalendarContent with DTSTART/DTEND and RRULE for weekly) without a category, and attaches it to a Sign-Up Group and Location through a Rock workflow. Runsheet finds schedules through the campus category tree (Sunday Services, Youth Services, Kids Services, All Events). A schedule created here must be placed in the right campus category so Runsheet can find it, and the two apps should share one schedule-rule module.
- F2. Whether a schedule created in Runsheet also needs a Sign-Up Group and Location (as RSVP opportunities do), or is a bare schedule that RSVP can attach later.
- F3. Who may add schedules. Assumed: runsheet editors, for their own campuses. RSVP requires a separate capability and Rock enforces a role allowlist. The no-permission state above covers a narrower rule.
- F4. Editing or archiving a schedule after creation is not in this design. It stays in RSVP or Rock.
- F5. Grow keeps its own category and editor restriction. Grow editors see only the Grow type.
- F6. Templates today are one master template per campus stored as a content channel. Several named templates with a type and a default flag need a storage change and a migration of the existing master templates.
- F7. Batch creation in the current app ("all sessions on this date", "upcoming dates") is not in this design. Say if it must be kept.

### Roster (personal Rock roster)
- Month grid with one marker per assignment (solid confirmed, hollow needs response, grey declined, legend in words). Tapping a marked day filters the list. A select filters by status.
- Assignments show whether or not a runsheet exists. The detail sheet shows role, team, call time and place, the runsheet link only when one exists and the user may view it, and "No runsheet has been created for this service" otherwise. It says nothing about runsheets the user may not view.
- Response states: Needs response, Sending to Rock (buttons locked), Confirmed, Declined, Response not sent (stays on the previous status, with Try again). Nothing shows as confirmed until Rock confirms. Offline: Accept and Decline are disabled with the reason.
- Decline asks for confirmation, plus a reason only when that Rock team asks for one (validated). Confirmed assignments offer "I can no longer serve". Declined ones offer "Accept instead". No swaps, no availability.

### Services
- Search, type filter (Sunday, Youth, Kids, Grow, Other), campus switcher for multi-campus users, grouped Today, This week, Later, Archived. Rows flag "You serve", "Changed", "key roles unfilled" (planners), team-only locks.
- New service and Duplicate: template or source, campus, service from the Rock schedule (validated). Templates open in the same workspace.

### Service workspace: timeline (default on every device)
- Collapsed activity: start time, duration, title, people, then one of: songs, detail preview, or the selected team's note.
- Expanded: detail (rich text), songs (key, BPM, song sheet), team notes as a fact list. Several activities can be open at once.
- Planners: Edit, Add below, and a menu with Move up, Move down, Duplicate, Delete. Delete confirms and offers Undo.
- Key roles: Rock linked ("From Rock roster", pick from Rock members), not linked ("names typed on the runsheet"), Rock unavailable (last saved names, warning, no editing). Roles cannot be changed offline.
- Preacher notes: shown only to people entitled to them, marked Restricted, never in PDF.

### Views (All and team views)
- Floating "View: All" button opens a small popover: All, Platform, Band, Screens, Broadcast, Lighting, Audio. It is a popover, not an accordion.
- A team view keeps every activity in place. Activities with nothing for that team go quiet (muted colour, regular weight, shorter row). Relevant ones show that team's note inline. In expanded activities the team's row is tinted and the others are muted.
- Switching views keeps expanded activities and the reading position (the first visible activity stays where it was), and returns focus to the button.

### Editing
- Phone: full-screen focused editor per activity. Tablet: right drawer. Desktop: replaces the context column so the timeline stays visible.
- Fields: title (required), duration stepper with direct entry, people (Rock search), detail with formatting bar, songs, the five team notes. The formatting bar shows bold, italic, underline, strikethrough and bulleted list, with numbered list, text colour, highlight, alignment and clear formatting under More. This keeps every format the current editor stores. Team notes and bulk grid cells take the same formats through the same bar when focused (the prototype shows the bar on Detail only). Changes save as you type. There is no Save or Publish button.
- Duration changes show the knock-on effect in place: new start and end, how many later activities move and the new planned end. The timeline updates immediately.
- Bulk edit (planners, every width since revision 6, see section 13): a grid over the same plan. Activity column is sticky. Cells save as you type, Tab moves across, Enter moves down. Switching between Timeline and Bulk edit keeps unsaved work.

### Sync states (planners, in the service header)
| State | Header chip | In the timeline and editor |
|---|---|---|
| Synced | check, "Saved · 9:46 AM" | nothing |
| Saving | spinner, "Saving" | field shows "Saving", row shows a hollow dot |
| Offline | "Offline · 3 waiting" + dark strip with last confirmed time | field "On this device only", row "Saved on this device, not synced" |
| Failed | "1 not saved · Retry" | field and row "Not saved", grid cell tinted |
| Conflicts | "3 to review" + strip with Review | rows "Needs your decision" |
| Access changed | "Not sent" + strip with Options | sheet: copy or discard |
Viewers see "Updated 9:46 AM" or "Offline" only.

### Collaboration
- Other editors appear as initials in the header and "is editing" on the activity they have open.
- If someone changes the field you are typing in, a note under the field shows their version with Keep mine and Use theirs. Nothing is overwritten silently.
- Version history lists every saved change with time, person and summary. Restore asks for confirmation and saves a new version on top.

### Change awareness
- A change by someone else puts an orange dot on the activity title and one line of orange text saying what changed. A bar above the timeline counts unseen changes. Home and Services flag the service.
- A change that lands while you are looking tints the row for 1.6 s and adds the dot, plus a toast naming who changed what.
- Lifecycle: the marks stay until you choose "Mark as seen" or leave the service, then they clear. No modal, no acknowledgment, no push, SMS or email.

### Runsheet tab (today's service; was "Live")
- Revision 6: the Runsheet tab opens the same workspace as Services (section 13). The Earlier band and time line below are unchanged and now belong to any running service, whichever way it was opened.
- Opens today's service for your campus (picker when there are several). Read-first: same timeline and views, no add or reorder controls.
- Activities whose planned time has passed go quiet but stay readable: muted text and the muted green row background (`--sunk`), so the past block reads as one band above the time line. The band starts with a header row, "Earlier · 9 activities, 8:00 AM to 9:44 AM", with Hide or Show. Hidden, the past rows collapse into that one row and the timeline starts at the campus time line. Default is shown, and the choice holds while you move between views. One thin line shows the campus-local time: "9:47 AM Manila time. Activities above were planned for earlier." The current activity is not highlighted and nothing is marked done.
- No service today: an empty state names the next one.

### Offline and reconciliation
- Readers keep the last confirmed plan with its time, and team views keep working.
- Planners keep editing text, durations and order. People search, songs, roles, roster responses, export, history and deletes of a service need a connection and say so.
- On reconnect, changes that do not touch anyone else's work sync at once. The rest wait in "Review offline changes": what synced, what others changed, and one card per conflict with both sides shown.
  - Same field edited: yours or theirs.
  - Edited here, deleted by someone else: keep the activity with your change, or accept the deletion.
  - Moved to different places: your order or theirs, both orders shown.
- "Apply and sync" unlocks when every card is decided. "Decide later" keeps the changes on the device and leaves the header chip and strip in place.
- If syncing fails, the sheet says nothing was lost and offers Try again, Copy my changes, Discard (confirmed).
- If edit access changed while offline, nothing is sent and the planner can copy or discard.

### Other capabilities kept
Share (link + QR, sign-in required), Export PDF (team view, key roles, never preacher notes), Duplicate, Compare (inline differences), Copy changes to other services (pick changes and targets), Delete service (confirmed), templates.

## 7. Component and state matrix

| Component | Default | Hover | Focus | Pressed | Disabled | Busy | Selected | Error |
|---|---|---|---|---|---|---|---|---|
| Primary button (ink fill) | yes | lighter fill | ring | 1px down | 50% + reason nearby | spinner + label | n/a | n/a |
| Outline button | yes | sunk fill | ring | 1px down | 50% | spinner | n/a | danger outline variant |
| Segmented switch | yes | n/a | ring | n/a | n/a | n/a | sunk fill + ink underline + bold | n/a |
| Text field, select, textarea | yes | n/a | focus border | n/a | n/a | n/a | n/a | 2px danger border + message under field |
| Activity row | yes | sunk | ring on row | n/a | n/a | "Saving" mark | expanded (chevron turns) | "Not saved" mark |
| Assignment row | yes | sunk | ring | n/a | offline: actions disabled | "Sending to Rock" | n/a | "Response not sent" |
| Menu option | yes | sunk | ring, arrow keys | n/a | 50% | n/a | check + bold | danger text for delete |
| Conflict choice | yes | n/a | ring | n/a | n/a | n/a | radio filled + sunk | n/a |

Panel states: each list has a skeleton in its final shape, an empty state with the next step, a filter-empty state with a clear action, and an error with Try again.

## 8. Accessibility

- Landmarks (nav, main, aside), one h1 per screen, aria-current on the current destination, aria-expanded on activities and disclosures, menus with arrow-key movement, dialogs with focus moved in, Tab kept inside, Escape to close, focus returned to the opener.
- Status is never colour alone. Live regions announce sync status, toasts and decision counts.
- Skip to content is the first Tab stop.

## 9. Coverage map and reference renders (`renders/`)

M = 390x844 at 2x. S = 320x640. T = tablet. D = 1440x900.

| Area | Renders |
|---|---|
| Sign-in and access gate | M43, M44, M45, D15 |
| Home by role | M01, M02, M03, M04, D01, D02, T01, S01 |
| Roster and responses | M05, M06, M07, M08, M09, M11, D03, T05 |
| Services, create | M12, M13, D04 |
| Timeline, expansion | M14, M15, D05, T03, S02 |
| Views (All and team) | M16, M17, D13, M30 |
| Key roles: linked, not linked, unavailable | M18, M19, M20 |
| Editing: phone, tablet, desktop, ripple | M21, T02, T04, D06 |
| Bulk edit | D07, D08 |
| Sync: offline, pending, failed | M10, M22, M24, D08 |
| Reconciliation | M25, M26, M27, M28 |
| Collaboration, change awareness | D12, D14, D10, M40 |
| Runsheet tab | M29, M30, M31, M32, M56, M57, D09, D20 |
| Loading, empty, error, no access | M33, M34, M35, M36, M11 |
| Song, share, delete, copy changes, compare, menu | M37, M38, M39, M41, D11, M23 |
| Keyboard focus | D16 |
| New service and new schedule | M13, M46, M47, M48, M49, M50, D18 |
| Templates | M51, M52, M53, M54, M55, D19 |
| Collapsed sidebar | D17, T06, D21 and D22 (collapsed, at rest; the animation itself was measured by script, not captured as a still), D23 (logo hover shows expand) |
| Logo | logo/runsheet-icon.svg, logo/runsheet-lockup.svg; in use in D01, M01, M43, D15 |

## 10. Out of scope, with reasons

- Dark theme: an option ("Backstage") was shown and not picked. Not designed further.
- Native app, push, SMS, email: excluded by the locked intent.
- Drag to reorder: reordering is by Move up and Move down, which works for touch and keyboard. Drag can be added later as an enhancement without changing the design.
- Print layout of the PDF itself: unchanged from today.
- Real authentication, Rock calls, offline storage, sync and conflict detection: simulated only. Feasibility and security of offline caching are engineering gates named in issue 143.

## 11. Fixture versus required structure

Names, songs, service times, counts, revision entries and the three conflict examples are fixtures. Layout, hierarchy, type, colour, spacing, copy patterns, states and behaviour above are the design.

## 12. Batch create (addition to revision 5, 2026-12-13)

Answers F7: Rico said to keep batch creation ("Keep it, back to designer"). This section and the B renders are the only change from revision 5. Scope note: `CHANGES-vs-rev5.md`.

### Where it lives
Services, "New service" sheet. No new screen and no new entry point. After a Rock schedule is chosen, a "Create for" group appears under Schedule. It is not shown before a schedule is chosen, when "New schedule" is chosen, or in "Duplicate this service".

### Create for (radio group, one choice)
| Option | Shown when | Hint line |
|---|---|---|
| This service only (default) | always, when the group shows | the schedule and date, for example "Sunday Service · 9:00 AM, Sun 27 Dec" |
| All sessions on this date | Rock has 2 or more sessions of the same service on the date (same name, different time) | "3 Sunday Service sessions on Sun 27 Dec: 9:00 AM, 11:00 AM, 4:00 PM" |
| Upcoming dates | Rock has 2 or more upcoming dates for the chosen schedule, counting the chosen date | "This date and the ones after it for Sunday Service · 9:00 AM" |
| All remaining sessions of this course | replaces "Upcoming dates" for a Grow course, which has a fixed set of sessions | "4 sessions, Sat 19 Dec to Sat 23 Jan" |

- An option that does not apply is not rendered. If neither batch option applies (a one-time event with one session), the group is not rendered and the sheet is exactly revision 5.
- The two batch options cannot be combined (same as the current app).
- Changing campus, type, date or schedule returns the choice to "This service only".
- "Start from" applies to every runsheet in the batch.

### Number of dates (Upcoming dates only)
- A stepper with direct entry, the same component as the activity duration stepper, 180 wide. Label "Number of dates", right-hand hint "Rock has 8 coming up", line under it "Counts Sun 20 Dec as the first date."
- Range 2 to the number of upcoming dates Rock returns. Default 4, or the maximum when it is lower. Minus is disabled at 2, plus at the maximum (40% opacity).
- A typed value outside the range keeps the last valid preview. On submit the field gets the 2px danger border and "Enter a number from 2 to 8." and takes focus. Nothing is created.
- A Grow course has no stepper. All remaining sessions are included.

### What will be created (preview, both batch options)
- Heading "What will be created", one summary sentence, then one row per runsheet in a bordered white list (radius 12, rows 44 high or taller, hairline dividers).
- Row: the part that varies is bold. All sessions: "**9:00 AM** · Sun 20 Dec". Upcoming: "**Sun 27 Dec** · 9:00 AM". Right side: plus icon and "New", or document icon and "Has a runsheet" with the row label muted.
- Summary: "3 runsheets will be created." With duplicates: "1 runsheet will be created. 2 already have a runsheet and are left as they are."
- Duplicates are never overwritten and never block the rest. They are listed, marked and skipped.
- Nothing to create: a quiet note "Nothing to create. All 3 already have a runsheet.", the rows still listed, and the primary button disabled.
- The preview updates as the option, count, date or schedule changes (polite live region).
- Primary button: "Create 3 runsheets" (the count of new ones, "Create 1 runsheet" for one). The closing line reads "Each runsheet is visible to people with access as soon as it is created."
- The preview uses the runsheets the app already knows. Rock is the final check at creation: a row can still end as Skipped if someone created that runsheet in the meantime.

### Creating
- The sheet becomes "Creating runsheets": "Creating 2 of 3. Keep this open until it finishes." and the same list with a live status per row: Waiting (clock), Creating in Rock (spinner), Created (check, ok colour), Skipped (document, muted).
- Footer: one disabled primary button with spinner and "Creating 2 of 3".
- The sheet cannot be closed while creating: no close button, the scrim and Escape do nothing. Focus is on the heading and progress is announced.
- Runsheets are created one at a time, in list order.

### Result
| Case | Title | Body | Footer |
|---|---|---|---|
| All created | "3 runsheets created" | "Each one starts from the template and is visible to people with access." plus, with skips, "1 skipped because it already has a runsheet." | Done (primary) |
| Some failed | "2 created, 1 not created" | danger note: "Rock did not accept 1 runsheet. The ones marked Created are saved. Try again for the rest." | Done, Try again (1) (primary) |
| All failed | "Nothing was created" | danger note: "Rock did not accept 3 runsheets. Nothing was changed. Your choices are kept if you close this." | Done, Try again (3) (primary) |

- Rows: Created and Skipped rows are buttons with a chevron that open that runsheet. Not created rows are plain with the danger tag. Under the list: "Open one to start planning."
- Try again runs only the rows marked Not created and shows the Creating state again. It is disabled offline with "Trying again needs a connection."
- Done, the close button and Escape close the sheet. The Services list then shows the new runsheets in their date groups with "From template, not edited yet". There is no toast, because the result sheet is the confirmation.
- After at least one runsheet is created the form is cleared for next time. After a total failure the form keeps its entries.

### Offline and permissions
- Offline: the two batch options are shown disabled with "Needs a connection." and only "This service only" can be chosen, because duplicates cannot be checked.
- Batch create follows the same permission as New service. People who cannot create do not see New service.

### Responsive
- Under 600: bottom sheet. Rows wrap the status under the label when the width is short (320).
- 600 and up: the same content in the 520 centered dialog. No layout change at 900 or 1180.

### Accessibility
- "Create for" is a fieldset with a legend. Radios are 20px inside 44px label rows. Stepper buttons are 44 by 44 and named "One date fewer" and "One date more".
- Status is icon plus word in every row. Row buttons read "Open Sun 27 Dec · 9:00 AM Created".
- Failure note is an alert. Focus moves to the sheet heading when the sheet changes to Creating and to the result.

### Out of scope for this addition
- Batch with "New schedule": a new weekly schedule still creates the runsheet for the first date only, as in revision 5. Use New service again with "Upcoming dates" once the schedule exists.
- Batch in "Duplicate this service". The current app has none.
- Combining all sessions with upcoming dates in one run.
- Undo for a batch. Each runsheet can be deleted from its More menu.

### Fixture notes
- Sunday Service has three sessions and eight upcoming weekly dates. Sun 13 Dec has all three runsheets, Sun 20 Dec has 9:00 AM and 11:00 AM, Sun 27 Dec has none.
- Prototype switches (not design): `grow=1` shows the Grow type for a Grow editor, `savefail=1` fails the last runsheet of a batch, `batchfail=all` fails all, `batchhold=2` freezes the Creating state at the second runsheet.

### Renders (`renders/`, B = batch, 390x844 at 2x unless stated)
| Render | State |
|---|---|
| B01 | Create for options, default |
| B02 | All sessions, 3 new |
| B03 | All sessions, 2 already exist |
| B04 | All sessions, nothing to create |
| B05, B15 | Upcoming dates, stepper and preview |
| B06 | Count validation error |
| B07 | Creating 2 of 3 |
| B08 | Result, all created |
| B09 | Result, partial failure with a skip |
| B10 | Result, nothing created |
| B11 | Offline |
| B12 | Grow course, all remaining sessions |
| B13 | Services list after a batch |
| B14 | 320 wide, wrapped skipped row |
| BT01 | 768 dialog |
| BD01 to BD05 | 1440: all sessions, upcoming (6), creating, partial failure, created |

## 13. Product name: Runsheet Studio (addition to revision 5, 2026-12-13)

Answers N1. Rico, relayed by the rico-mode main session at about 16:3x Manila time: "Runsheet Studio everywhere". The product is named Runsheet Studio in the rail, the app copy and the lockup.

| Place | Revision 5 | Now |
|---|---|---|
| Desktop rail wordmark (900 and up) | "Runsheet" | "Runsheet" with "Studio" on a second line |
| Sign-in, no access heading | "This account has no Runsheet access" | "This account has no Runsheet Studio access" |
| Sign-in, no access lead | "Runsheet is for people on a Favor Church ministry team." | "Runsheet Studio is for people on a Favor Church ministry team." |
| Browser title | "Runsheet V3 design prototype" | "Runsheet Studio V3 design prototype". Production page titles and metadata use "Runsheet Studio" |
| Sign-in lockup | "Runsheet Studio" | unchanged |

- Rail wordmark: "Runsheet" stays Favorvetica Bold 22 in --nav-ink. "Studio" sits 2px under it in Favor Sans 400 at 15, --nav-muted, echoing the lockup's bold and light pairing. One line does not fit: at 240 wide it runs under the collapse button. Stacked, the wordmark ends 28px before the button. The destination list does not move. Collapsed (72) shows the icon only, as before.
- Not renamed: the fourth destination stays "Runsheet" (Rico named that tab on 2026-12-13, and it means today's runsheet, not the product). The word "runsheet" for the document itself is unchanged everywhere ("Create runsheet", "Open runsheet", "Runsheet deleted.").
- Under 900 the product name does not appear in the app chrome (icon plus page title), so phone and tablet screens are unchanged apart from the sign-in no-access copy.
- The 88 revision 5 renders in `renders/` were not regenerated. Desktop renders there (D and T at 1024) still show the one-line "Runsheet" rail. N01 to N03 are the reference for the rail.

| Render | State |
|---|---|
| N01 | Rail at 1440, Home |
| N02 | Rail at 1024, Roster |
| N03 | Rail collapsed, 1440 |
| N04 | Sign-in, no access, 390 |
| N05 | Sign-in, 1440 |
| N06 | Sign-in, no access, 1440 |
| N07 | Home at 390 (no change in chrome) |

Note for revision 6: section 12 is carried unchanged from the batch-create addition (`.scratch/runsheet-v3-batch-design/prototype`, `sha256:de00f9ba…0f598`), which is awaiting its own Gold Stamp. It is included so the journey from a batch result into the workspace can be shown (R6-E04, R6-E05). A Gold Stamp on revision 6 does not stamp section 12.

## 13. Revision 6: one workspace per service, read-first while live, bulk edit on every width

Original intent: `~/.claude/skills/rico-mode/state/briefs/runsheet-v3-rev6-design.md` (decisions D1 to D6). Reference renders are `renders/R6-*.png`. The other renders in `renders/` are the revision 5 screen list rendered again on revision 6.

### 13.1 One workspace (D1)

- A service has one screen. `#/service/ID` and `#/runsheet` render the same workspace: same header, bar, timeline, context column, bulk grid and menus.
- Only the entry differs. From Services, Home, Roster, a batch result or a shared link, the header starts with Back to Services. From the Runsheet tab there is no Back, and the title is a picker when the campus has more than one service today ("Today · Manila", each option with Live or Ended after its time).
- Highlighted tab (Rico's change before stamp, 2026-12-13): whenever a service workspace is open, the Runsheet tab is the highlighted tab (`aria-current`), on the bottom tab bar and the rail, whichever entry was used. This holds for running, upcoming and past services and for the No access state of a service. A template is not a service, so a template keeps Services highlighted. The back arrow still returns to where the person came from.
- The Runsheet tab opens the service that is running, else the next one today, else the last one. No service today: the revision 5 empty state, unchanged.
- Under 900 the Runsheet tab header has no logo and no avatar. Account is the last item of the More menu there.
- No fifth destination, no Planning or Live mode switch.

### 13.2 Lifecycle, by campus-local time

| State | When | Header sub line | Timeline |
|---|---|---|---|
| Upcoming | before the first activity starts | time, date, campus, venue | plain chronological timeline |
| Running | from the first activity's start to the planned end | "Live" with the signal icon, then time, date, campus, venue. Under 600 and from 900 to 1179 the date is left out to keep campus and venue visible | Earlier band, muted elapsed rows on the sunk ground, one thin campus time line. Unchanged from revision 5 |
| Past | after the planned end, or an earlier date | "Ended", then time, date, campus, venue | plain timeline, no time line, nothing muted |
| Template | no date | "Template · campus" | template planning, no live marks |

- Live and Ended are words, bold, in the text colour. No colour carries them alone. The current activity is not highlighted and nothing is marked done.
- A running service opens scrolled to the campus time line with one earlier activity in view (to the Earlier row when the band is hidden). This happens on open only. Enabling editing, changing view or switching Timeline and Bulk edit never moves the reading position.

### 13.3 Workspace bar (control placement)

One bar holds workspace mode. It is the only new chrome.

| Width | Where | Contents |
|---|---|---|
| under 900 | second row of the dark header, 52px, 1px `--nav-cur` rule above | see states below |
| 900 and up | inside the header row, between the sync chip and Share | same controls, no message text under 1180 |

| Who and when | Bar shows |
|---|---|
| Volunteer, view only | no bar at all |
| Planner, upcoming, past or template | Timeline / Bulk edit switch, then other editors' initials |
| Planner, running, reading | "Editing is off during the service", other editors, outline button "Edit" (pencil icon). Under 900 this row is not part of the fixed header: it sits under it and scrolls away, and Edit is also the first item of the More menu (14.21) |
| Planner, running, editing | Timeline / Bulk edit switch, other editors, filled button "Finish editing" |

- Switch labels have icons at 1180 and up only. The sync chip shows the time at 1180 and up only. Under 360 the button reads "Finish" and other editors are left out of the bar.
- Phone landscape (600 to 899 wide, 560 or less high): the bar joins the header row, as at 900.
- The floating View button is unchanged and now also shows in Bulk edit. It hides while the keyboard is up. In Bulk edit at 900 and up it sits 16px above the grid footer.

### 13.4 Read-first while live (D2, D5, D6)

Before Edit (planner on a running service):
- No Timeline / Bulk edit switch, no Edit, Add below or More on activities, no Add activity, key roles are plain text, no Upload notes, no Restore in version history. More menu: Share, Export PDF, Version history, Duplicate, Compare, then "Turn on Edit for more actions."
- Still available: expand activities, team views, Earlier band, songs, key roles and preacher notes (when entitled), Mark as seen, Review for offline conflicts.
- Activity swipe actions from the separate motion work are not attached.

Edit:
- One tap. No dialog, no acknowledgement. Focus stays on the same spot, now "Finish editing". A status line announces "Editing is on."
- The timeline does not change shape: Earlier band, muted elapsed rows, time line, team view and expanded activities stay as they were. Edit, Add below, More, Add activity and role pickers appear.
- Editing stays on across Timeline and Bulk edit, team views, the activity editor and sheets.

Finish editing:
- One tap, back to reading, Bulk edit returns to Timeline. A toast says "Editing is off. Your changes are saved.", or how many changes are still saving, saved on this device, or waiting for a decision. Nothing is discarded. The sync chip, offline strip and conflict strip stay.

Reset: leaving the workspace, or choosing another service in the picker, ends editing for that visit. Coming back starts reading again. Editing one service never turns it on for another. If a service starts while a planner already has it open and is editing, editing stays on and "Finish editing" appears; reading applies from the next visit.

Outside a running service planners edit exactly as in revision 5. Volunteers and view-only users never see any of these controls.

### 13.5 Bulk edit on every width (D3)

Columns, same order everywhere: Activity (editable, sticky), Start (view only, computed), Min (editable number), People (view only), Detail, Main instrument, LED / Live screens, Overlay / Broadcast, Lighting, Audio (editable text). One row per activity, the whole plan including elapsed activities.

| | under 360 | 360 to 899 | 900 and up |
|---|---|---|---|
| Activity (sticky) | 116 | 144 | 220 |
| Start / Min / People | 90 / 56 / 136 | 90 / 56 / 136 | 88 / 64 / 160 |
| Detail | 240 | 240 | 260 |
| Main instrument / Screens / Broadcast / Lighting / Audio | 176 / 184 / 184 / 176 / 184 | same | 180 / 200 / 200 / 180 / 200 |
| Cell | 44 high, 16px text | 44 high, 16px text | 40 high, 15px text (44 and 16px on a touch screen) |

- Frame: the grid fills the space between the header and the tab bar and is the only thing that scrolls, both ways. The app shell never scrolls sideways. Column headers stick to the top, 44px. Activity sticks to the left and gains a shadow once the grid is scrolled.
- More columns: (a) a position bar under the header, 8px, dark thumb on the ground colour; (b) a 44px "Show more columns" button at the right end of the header row, which scrolls one screen right and goes away at the last column; (c) a soft shade down the right edge; (d) the widths cut the fourth column at 320 and 390.
- Editable cells are white. View-only cells are on the ground colour with muted text and their header says "Auto" (Start) or "View only" (People). Tapping one explains where to change it.
- Focus: 2px focus ring around the whole cell. The row's Activity cell goes to the sunk colour with a 3px ink bar, and the column header gets a 3px ink underline, so the cell can be placed after a sideways scroll. A tap anywhere in a cell starts typing.
- Long text: the cell grows as you type and the grid scrolls to keep its end above the keyboard.
- Keyboard up (under 900 or any touch screen): the tab bar and View button hide, the grid ends at the keyboard, and a 52px cell bar sits on the keyboard: column name with save state ("Saving", "On this device only", "Not saved"), activity name, then Previous cell, Next cell, Same column next activity, and Done (hides the keyboard). Min opens the number pad. Text cells open the text keyboard, where Return adds a line. On a screen 560 or less high the header also hides while the keyboard is up.
- Hardware keyboard: Tab and Shift+Tab move across, Enter moves down, Shift+Enter adds a line. Unchanged.
- Saving: as revision 5. A pending cell has the warm tint and a hollow dot in its corner. A failed or conflicting cell has the red tint and "!". The header chip, offline strip and Retry are unchanged. Switching to Timeline keeps pending work.
- Running service: a thin row carries the campus time ("9:47 AM Manila time. Rows above were planned for earlier."). Rows above it are fully editable and not muted.
- Footer: Add activity, "13 activities · Planned end 10:46 AM", and the note that people, songs and reordering are edited in the timeline. At 900 and up it is fixed under the grid. Under 900 it follows the last row and stays in view sideways.
- Loading, empty runsheet, error and no access are workspace states (revision 5) and look the same in either mode.

### 13.6 Team view in Bulk edit (D4)

- One selection for both modes, changed from the same View button.
- The team's column: header inverted (ink ground, light text) and a 2px ink frame down the column. Platform selects People. The other team columns keep their place and stay editable, with regular-weight muted headers and muted text. Activity, Start, Min and Detail never change. All returns every column to normal.
- Choosing a team in Bulk edit, or entering Bulk edit with a team chosen, scrolls the grid so that column sits next to Activity (no animation under reduced motion).
- Team view is presentation only. Kids, Grow and other restricted runsheets follow revision 5 access and are not reachable through the grid.

### 13.7 Gestures and motion

- The grid frame takes sideways and vertical pans and nothing else. No row action can start inside it.
- Activity swipe actions exist only when editing is available: not for volunteers, not for view-only users, not for a planner who is reading a running service.
- Scrolling, tapping and expanding never change the plan. Move up and Move down are unchanged. No drag to reorder. Gesture mappings stay with the separate motion design.
- Motion: bar swap and menus use the existing 120 to 220ms ease-out. Column locate uses a smooth scroll. All of it stops under reduced motion.

### 13.8 Component and state matrix (additions)

| Component | Default | Hover | Focus | Pressed | Disabled | Busy | Selected | Error |
|---|---|---|---|---|---|---|---|---|
| Edit (outline, on the bar) | yes | `--nav-cur` fill (sunk at 900 and up) | ring (#9cc8ff on dark) | 1px down | not shown when not allowed | n/a | n/a | n/a |
| Finish editing (filled) | light fill on dark; ink fill at 900 and up | white; lighter ink | ring | 1px down | n/a | n/a | n/a | n/a |
| Service picker (title) | title plus chevron | n/a | ring around the title | n/a | absent with one service | n/a | check on current | n/a |
| Grid cell, editable | white | n/a | cell ring, row and column marks | n/a | n/a | warm tint plus hollow dot | n/a | red tint plus "!" |
| Grid cell, view only | ground, muted | n/a | not focusable | hint toast | n/a | n/a | n/a | n/a |
| Column header | sunk | n/a | n/a | n/a | n/a | n/a | inverted (team) | n/a |
| Show more columns | sunk, chevron | rule colour | inset ring | n/a | removed at the last column | n/a | n/a | n/a |
| Cell bar button | plain | sunk | ring | n/a | n/a | n/a | n/a | n/a |

### 13.9 Accessibility

- Every new control is 44px or larger. The picker's hit area is the whole title block. Contrast computed for every new pair, lowest 5.76:1 (list in RECEIPT.md).
- Live, Ended, pending, failed, view only and the selected team are each a word, an icon or a shape as well as a colour.
- The bar announces "Editing is on." and "Editing is off." Focus stays on the Edit / Finish editing position. The grid is a table with column headers, a labelled scroll region, and a label on every cell ("Lighting, Sermon").

### 13.10 Coverage map (`renders/R6-*`)

P and G = 390x844 at 2x. S = 320x640. T = tablet. D = 1440x900. E = entry journeys.

| Scenario from the brief | Renders |
|---|---|
| Upcoming service, planner editing | P14, P10, G01, G16, D07, D15 |
| Running, read-first | P01, P02, P03, P11, P26, S01, T01, T06, D01, D13 |
| Enable editing, live context kept | P04, P05, P25, S02, T04, D02, D03 |
| Finish editing | P06, P22, D14 |
| Revisit resets | journey J5, J6 (scripted) |
| Mobile bulk edit | G02, G03, G04, G14, G17, G19, T05 |
| Inline editing with keyboards | G05, G06, G07, G08, G18, G20, T03, D06 |
| Team selection in both modes | P13, P26, G09, G10, G11, T02, D05 |
| Earlier activities | P02, P11, G14, D04 |
| Volunteer | P12, P13, D08 |
| Past and template | P15, P16, P17, D09, D10 |
| Multiple services today | P09, P10, P27, P28, D11 |
| No service today | P18 |
| Collaboration and change awareness | P01, P02, P04, D01, D02 |
| Offline and conflicts | P21, P22, P23, G12, G13, D12 |
| Menus and history under read-first | P07, P08, P24 |
| Entry points | E01, E02, E03, E04, E05, journeys J17, J18 |
| Loading | P19 |
| Responsive | S01, S02, G17 to G20, T01 to T06, D01 to D15 |
| Accessibility | D13, journey J21, script checks on every render |

Links: any R6 state opens from `index.html?role=both#/runsheet` plus `&do=liveEdit:on;mode:bulk;lens:audio`, `&clock=before|during|after`, `&kb=sim|off`. The exact URL of each render is in `../shot.mjs`.

### 13.11 Decisions the designer made that Rico may change

- R1. Running means first activity start to planned end, campus time. No grace period.
- R2. A running service opens at the campus time line.
- R3. On a touch keyboard Return adds a line and the cell bar moves between cells. With a hardware keyboard Enter moves down as before.
- R4. While reading a running service the More menu leaves out Copy changes and Delete service, and version history has no Restore.
- R5. Wording: "Edit", "Finish editing", "Editing is off during the service", "Live", "Ended".
- R6. Under 900 the Runsheet tab header drops the logo and avatar. Account moves into More there.
- R7. From 900 to 1179 the switch has no icons and the sync chip has no time. This differs slightly from revision 5 at 1024.
- R8. The bulk grid shows a campus time row for a running service.
- R9. A service that starts while a planner is editing it does not interrupt them.
- R10. The Runsheet tab defaults to the running service, then the next one today.
- R11. Batch create (section 12) is carried in unstamped so its journey can be shown.

### 13.12 Out of scope

- Swipe action mappings, drag to reorder and the motion language: owned by the separate motion design.
- People, songs and reordering inside the grid: excluded by the brief.
- Rich text formatting bar in grid cells on phones: revision 5 states cells take the same formats through the same bar and shows it on Detail in the editor only. Not redrawn here.
- A real on-screen keyboard: simulated. The cell bar's position on a real phone depends on the browser's visual viewport and needs a device check in engineering.


## 14. Motion and gestures (addition to revision 6, 2026-12-14)

Status: AWAITING GOLD STAMP. This section and the files named in `CHANGES-vs-rev6.md` are the only scope asking for a stamp. Sections 1 to 13 stay as stamped in revision 6. Where a line in sections 1 to 13 says motion is "hover, press and disclosure only", or that swipe and drag "stay with the separate motion design", this section replaces it.

Source of intent: `~/.claude/skills/rico-mode/state/briefs/runsheet-motion-gold-stamp.md` (locked decisions D1 to D12, sections A to M). One product answer was added by Rico on 2026-12-14 (ask b54c74, option Q1-A): the base is Gold Stamped revision 6, not revision 5. Gestures exist only where editing is allowed. The read-first live state has none. Bulk edit stays as revision 6 has it.

How to open: serve this folder (`python3 -m http.server 4177 --bind 127.0.0.1`) and open `http://127.0.0.1:4177/index.html`. Use a phone, or a desktop browser narrowed under 900 px, where a mouse drag behaves like a finger (prototype convenience only). Account sheet, "Prototype controls": Motion (Follow system, Expressive, Reduced), Slow motion 4x, Show gesture hints again, Campus clock + 5 min, Someone moves an activity.

### 14.1 Principles

- M-P1 Motion explains: where a thing came from, where it went, what changed. Nothing moves only to decorate.
- M-P2 Two kinds of spring. Spatial springs move and resize things and may overshoot. Effect springs change opacity and colour and never overshoot.
- M-P3 Your own action is physical. Someone else's change is quiet (14.9).
- M-P4 A finished animation never claims a save. Saved, queued and failed are shown by the sync chip and row marks, which change only when the state changes (14.11).
- M-P5 A running service is calm: same choreography, no overshoot (14.10).
- M-P6 Every gesture has a visible control that does the same thing (14.13). No layout, density, colour or type from revision 6 was changed to make room for motion.

### 14.2 Motion system

Springs are defined by stiffness and damping ratio at mass 1. Durations are derived, not chosen. The values use Material 3 Expressive's split between spatial and effects springs as the reference. The numbers are Runsheet's own.

| Token | Stiffness | Damping ratio | Reaches 90% | Settles | Overshoot | Used for |
|---|---|---|---|---|---|---|
| spatial-fast | 800 | 0.6 | 83 ms | 433 ms | 8.2% | Press and release, swipe release, row lift and settle, list reflow, popovers, tab indicator, small elements |
| spatial | 380 | 0.72 | 138 ms | 487 ms | 3.1% | Sheets, editor container, service open and close, entry into the app |
| spatial-slow | 200 | 0.75 | 196 ms | 650 ms | 2.3% | Sign-in screen leaving |
| effects-fast | 3800 | 1 | 67 ms | 250 ms | none | Outgoing content, popover and toast fade |
| effects | 1600 | 1 | 100 ms | 329 ms | none | Incoming content fade, scrims, text swaps |
| effects-slow | 800 | 1 | 142 ms | 417 ms | none | Remote time change |
| exit | cubic-bezier(.3, 0, .8, .15) | | | 200 ms | none | Sheets and side panels leaving |

Modes, chosen automatically:

| Mode | When | What changes |
|---|---|---|
| Expressive | Default | Tokens as above |
| Calm | Any workspace whose service is running by campus time, for every role, editing on or off | Spatial springs use damping ratio 1 (no overshoot): fast 417 ms, default 542 ms, slow 704 ms to settle. No first-use hint plays |
| Reduced | System "reduce motion" is on | Spatial motion is removed: things are at their end state at once. Effect fades are 100 ms linear. Finger-following stays direct. Release snaps |

Rules:
- Only transform-type properties (translate, scale, rotate), clip-path and opacity animate. No background, border or text colour is ever animated (14.20).
- Exits are faster than entrances and never overshoot.
- Stagger is 16 to 50 ms per item and stops after 10 items.
- Rows keep their identity across any change. A row that stays moves from its old place to its new place (spatial). A row that appears scales from 96% and fades in. A row that leaves fades out at 96% in place while the rows below close the gap.
- A start time that changes because of your action rolls up 9 px and fades in, staggered 28 ms per row downward. A start time changed by someone else only fades (effects-slow), with no stagger.
- Nothing re-renders under a finger. While a drag or swipe is in progress, or a swiped row is open, incoming updates wait and apply when it ends.

### 14.3 Choreography by surface

| Code | Surface | Trigger | What happens | Tokens | Reduced |
|---|---|---|---|---|---|
| C1 | Sign-in to app | Sign-in succeeds | The app bars are in place at once and do not move. The sign-in screen fades out, then the Home body fades in (fade through, 14.20) | timed fade | Fade, 100 ms |
| C2 | Tab to tab (under 900) | Tap a tab | The top bar and the tab bar do not move, fade or resize. The title text changes in place. The page body fades through: old body out in 90 ms, new body in over 200 ms starting at 70 ms. Nothing travels sideways. The orange tab mark slides from the old tab to the new one. It is the only motion in the bar | timed fade, spatial-fast for the mark | Fade, 100 ms. Mark jumps |
| C3 | Open a service (under 900) | Tap a service row | Same fade through as C2. The workspace bar replaces the page bar in place, at once. The tab mark slides to Runsheet | timed fade, spatial-fast for the mark | Fade, 100 ms |
| C4 | Back to Services (under 900) | Back arrow | Same fade through. The list returns at the scroll position it was left at | timed fade | Fade, 100 ms |
| C5 | Desktop navigation (900 and up) | Rail link | Same fade through, no rise. The rail does not move. Its orange mark slides to the new item | timed fade, spatial-fast for the mark | Fade, 100 ms |
| C6 | Expand or collapse an activity, Key roles, Earlier | Tap | Rows below slide to make or close the space. The body fades in at 96% scale. The chevron turns with a spring | spatial | Instant |
| C7 | Team view | Pick a view | The menu grows from the View button (94% to 100%, one 90 ms fade, no item stagger). The button label rolls. Rows that change height reflow. The team line fades in | spatial-fast, effects | Instant, fades |
| C8 | Bottom sheet (under 600) | Open, close | Rises from the bottom edge with a small overshoot, scrim fades. Leaves downward on the exit curve. Can be dragged down by its header: past 30% of its height or a fast flick closes it, otherwise it springs back | spatial, exit | Fade |
| C9 | Dialog (600 and up) | Open, close | Scales from 92% and fades in. Leaves to 96% | spatial-fast, effects-fast | Fade |
| C10 | Popover menu | Open, close | Scales from 94% from the corner nearest its button with one 90 ms fade | spatial-fast, effects-fast | Fade |
| C11 | Toast | Shows, times out | Rises 20 px from 96%. Leaves down 12 px | spatial-fast | Fade |
| C12 | Insert, duplicate, delete, Undo, Move up, Move down | Your action | Insert: rows below open the space, the new row scales in. Duplicate: the copy slides out from under its source. Delete: after confirmation the row fades in place and rows below close up. Undo: the reverse of delete. Move: the two rows pass each other | spatial | Instant. The toast or announcement carries the change |
| C13 | Loading to content | Data arrives | Fade through, as C2: placeholders out, content in. No stagger | timed fade | Fade, 100 ms |
| C14 | Roster month | Arrows | Month grid fades in. No travel | effects | Instant |
| C15 | Sync chip | State changes | The words and icon change in place. No motion in the top bar | none | Same |
| C16 | Offline and conflict strips | State changes | The strip appears under the top bar, at once. The bar above it does not move. Under 900 the offline strip on Home, Roster and Services sits below the bar (revision 6 had it above) | none | Same |
| C17 | Press feedback | Finger or mouse down | Buttons in the page body and the View button scale to 96% and 95% and spring back. Buttons in the top bar and tabs in the tab bar do not scale. No background colour change on press | spatial-fast | None |

### 14.4 Activity swipe (planner, service workspace)

Available when editing is allowed: planner, service not in read-first. Never for volunteers or view-only users: the action buttons are not in the page for them.

- Swipe right reveals Edit (88 px wide, deep green `#18291f`). Swipe left reveals Duplicate (80 px, `#485347`) and Delete (80 px, `#a8261c`). Each is an icon over a word in `#eef3ea`, 13 px bold. The whole item slides, expanded body included.
- Direction lock: the gesture is a swipe only after 10 px of travel where sideways movement is more than 1.2 times the vertical movement. Otherwise the page scrolls. A swipe cannot start on a text field.
- The row follows the finger exactly up to the action width. Past it, travel is 22% of finger travel and the action buttons stretch. A full swipe does nothing more: it never edits, duplicates or deletes.
- Release: opens if past 45% of the action width and not moving back faster than 250 px/s, or if flicked open faster than 350 px/s. Otherwise closes. The settle uses spatial-fast and carries the finger's speed.
- Open: only one row at a time. The actions are real buttons. Tap one to run it. Edit opens the editor (14.6). Duplicate runs at once. Delete opens the existing confirmation, then the existing Undo toast.
- Dismiss without changing anything: tap the row, tap anywhere else, scroll more than 12 px, press Escape, or swipe back. The first tap after a row is open only closes it.
- Tap still expands. Long press still starts reordering (14.5).

### 14.5 Reordering

Entry, all with the same result:
- Hold an activity row for 450 ms (finger within 8 px). From 140 ms the row presses in to 98.5% so the hold is felt.
- Row menu: "Reorder activities" (under Move up and Move down). Workspace More menu: "Reorder activities".

Reordering state:
- The workspace bar changes to: "Reordering", the count moved, Move up, Move down, Undo, Done. Rows condense to two lines (time and duration, title and people), expanded bodies close, and each row shows a handle at the right. Add activity is hidden. The timeline background does not change: the open slot is shown by the gap and the lifted row is shown by its shadow and ring.
- Drag: after the long press the same finger drags the row. Later, drag by the handle (64 px wide zone) with no wait, or long press a row again. The rest of the row scrolls the page as usual.
- Lifted row: white surface, 12 px radius, 1 px ink line, deep shadow. Under 900, where rows run edge to edge, it detaches to 97% so its corners and shadow clear the screen edges. At 900 and up it grows to 102%. It follows the finger exactly.
- Neighbours slide to open the slot under the lifted row's centre (spatial-fast).
- Start times update while dragging for every row that would change. A changed time turns accent-text colour and shows an arrow and "Was 9:15 AM" (up arrow means earlier, down arrow means later). Durations never change.
- Near the top or bottom edge the page scrolls, up to 14 px a frame.
- Drop: the row settles into the slot with the finger's speed carried in, the change is saved through the normal sync path at once, the changed times pulse in order, and "Was" stays until the next move or Done.
- Cancel a drag: release over the header, which reads "Drop here to cancel" and reads "Release to cancel" with a 4 px ring when the finger is on it (words and ring change at once; the background stays the bar colour). Or press Escape. The row returns. Nothing is saved.
- Undo reverts the last move, repeatedly. Done leaves the state and rows return to their normal size. Leaving the workspace also leaves the state.
- Without dragging: tap a row to select it (white surface, 2 px ink ring), then Move up or Move down in the bar. Keyboard: Tab to a row, Space or Enter selects, Arrow keys move it, Escape deselects, Escape again finishes. Each move is announced: "MC1 moved to position 2 of 13. Starts 8:10 AM."
- Team views: reordering works in every view and always changes the one real service order. Rows less relevant to the chosen team stay muted and move like any other.
- Each move is its own saved change. There is no draft order and no batch save. This keeps the existing save, offline and conflict rules as they are.

### 14.6 Editor as the same object

- Phones (under 600, full-screen editor): the editor grows out of the activity row (12 px rounded clip from the row's rectangle to the full screen, spatial). The editor content sits still at its final place and is uncovered by the growing clip, with a 70 ms fade at the start. No separate flying title: it read as a doubled title in frame checks.
- Return: the editor collapses back into the row at its current place, fading out over 110 ms part-way, and the timeline is where it was left, same scroll position, same expanded rows.
- Return unchanged (the cancel case, since edits save as you type): no further feedback.
- Return changed: the row shows the new text with no colour change. If the duration changed, later start times roll in order. The sync chip shows Saving, then Saved or Not saved. The row carries its own "Saving", "Saved on this device, not synced" or "Not saved" mark as in revision 6.
- New activity (Add below, Add activity): the space opens in the timeline and the editor grows from the new row.
- Tablet (600 to 1179): the editor panel slides in from the right edge and the activity being edited is held on the sunk colour so the two read as one object. Desktop 1180 and up: the editor replaces the context column with a 12 px rise and fade, and the row is held the same way.

### 14.7 Assignment gestures (Home and Roster)

Eligible rows: a personal assignment that needs a response and is not already sending. Other rows do not move.

- Swipe right, partial: reveals Accept (104 px, green `#24583f`, check and word). Release past 45% leaves it open. Tap it to accept.
- Swipe right, full: past half the row width (at least 150 px), or a fast flick, the row is armed: the label reads "Release to accept" and the check grows. Release accepts at once. No dialog and no second tap. Moving back before release disarms it.
- After release: the row springs back over the green track without overshooting, and shows "Sending to Rock" ("Sending" under 480 px so the row keeps its height). Only when Rock confirms does the tag change to Confirmed (the check springs in) with the toast "Accepted. Rock confirmed your response." If Rock does not confirm, the row stays "Needs response" with "Response not sent" and the buttons remain.
- Swipe left: reveals Decline (104 px, red). Tap it, or swipe past half the row and release ("Release to decline"), to open the confirmation. A swipe never declines.
- Confirmation: "Decline this assignment?" with the role, service and date, what happens next, and Keep assignment and Decline. When the Rock team asks for a reason it is a list of five choices (was a drop-down), each a 44 px row. Decline without a choice is refused with "Choose a reason to decline." and the list nudges sideways once. Keep assignment, the close button, the scrim, Escape and dragging the sheet down all leave the assignment unchanged.
- The visible Accept and Decline buttons stay and use the same paths.
- Offline: responses still need a connection (revision 5 rule). The row resists (18% travel, 28 px at most) and shows "Offline" in grey. Nothing is sent.
- Home's next assignment card is not a row and does not swipe. It keeps its buttons.

### 14.8 First-use hints

- Shown once per person and per context (assignments, activities), 0.7 s after arriving, only on touch-sized layouts, never while a sheet or editor is open, never during a running service, never to roles without the gesture.
- A tip line appears above the list: "Swipe right to accept. Swipe left to decline." or "Swipe a row for Edit, Duplicate and Delete. Hold a row to reorder." with Got it. It does not block anything and stays until dismissed or the screen is left.
- With it, the first fully visible eligible row slides to show one action, returns, shows the other side, returns. Any touch stops it. It cannot run an action. If no eligible row is on screen, it waits for the first scroll that brings one in.
- Reduced motion: the tip line only.
- No permanent swipe marks on rows. The reorder handle shows only in the reordering state.

### 14.9 Your changes and other people's changes

- Yours: physical, as in 14.3 to 14.7. No orange tint.
- Theirs: as revision 6 except that the 1.6 s row tint is removed (14.20). Orange dot, the change line, a toast naming who changed what, and "is editing" on the row. Their start-time changes fade, they do not roll.
- Reading: a remote change is applied at once. The first visible row is held at the same place on screen, so the activity being read does not move. Rows do not travel for a remote change.
- A finger is down (swipe or drag), or a swiped row is open: nothing is applied until it ends.
- Reordering state: remote text and duration changes apply as above. A remote change to the order, an insert or a delete waits: the bar shows "1 update waiting", and it applies when Done is pressed, with the usual dot and toast.
- Editing an activity: revision 6 rules (the field conflict note).

### 14.10 Live service

- Read-first (a planner reading a running service, and every volunteer and viewer at any time): no swipe, no long press, no reorder entry in either menu, no hint. Checked by the action buttons not being in the page.
- A planner who turns Edit on for the visit gets the planner gestures, with calm springs.
- Earlier band, time line, muted elapsed rows, team views and change awareness are as stamped. Show and Hide of Earlier reflow without overshoot. When the campus clock passes an activity's end, the row takes the elapsed look and the time line moves below it without overshoot. Elapsed still means planned time passed, not completed.

### 14.11 Sync and offline

| State | Shown as | Motion |
|---|---|---|
| Saving | Chip "Saving" with spinner, row mark "Saving" | Changes in place |
| Saved | Chip "Saved" and time | Changes in place |
| Offline, queued | Chip "Offline, n waiting", strip under the header, row mark "Saved on this device, not synced" | Strip appears at once. No check, no success motion |
| Failed | Chip "n not saved, Retry", row mark "Not saved" | Changes in place. No success motion |
| Conflicts | Strip "Back online... need your decision", chip "3 to review", review sheet | As revision 6, sheet motion per C8 or C9 |

Reordering offline is queued like any other edit and reconciled by the existing rules ("Moved to different places"). No sync policy is added or changed.

### 14.12 Touch feedback (where the device supports vibration)

| Moment | Pattern |
|---|---|
| Long press takes hold | 10 ms |
| Lifted row passes a slot | 4 ms |
| Drop or cancel | 8 ms |
| Accept arms, disarms | 12 ms, 4 ms |
| Accept commits | 8 ms, 40 ms pause, 14 ms |
| Decline threshold released | 8 ms |

None in reduced motion. iPhone browsers do not expose vibration to web pages: treat as unverified there.

### 14.13 Accessibility and equivalents

| Gesture | Same action without it |
|---|---|
| Swipe right for Edit | Edit button in the expanded activity |
| Swipe left for Duplicate, Delete | More menu in the expanded activity |
| Long press and drag | Move up, Move down in the row menu. Reorder activities in both menus, then tap or Space to select and the bar buttons or Arrow keys |
| Full swipe to accept | Accept button on the row and in the assignment sheet |
| Swipe to decline | Decline button on the row and in the assignment sheet |
| Drag sheet down | Close button, Escape, scrim |

- Hidden action buttons are inert and out of the tab order until their row is open.
- Announcements (polite live region): reordering on and off, each move with position and new start time, undo, cancel. Accept, decline, delete and duplicate are announced by their toasts. Sync changes by the chip.
- Focus: stays on the moved row after a keyboard move. Returns to the row after the editor closes. Goes to the first reason when decline is refused.
- Targets: every new control is at least 44 by 44 px. The Undo button in toasts was 35 by 32 px in revision 6 and is now 44.
- Contrast, computed: Edit 13.6, Duplicate 7.2, Delete 6.3, Accept 7.3, Offline label 6.1, "Was" on ground 5.8, on white 6.8, on the sunk well 5.1, tip 13.9, cancel zone 6.7. All 4.5 or more.
- Colour is never the only signal: changed times carry an arrow and "Was", armed states change their words, selected rows carry a ring, queued and failed carry words and icons.
- Desktop: swipe and long press do not exist for a mouse at 900 and up. Nothing depends on them.

### 14.14 Responsive behaviour

| Width | Swipe | Reorder | Editor | Sheets | Navigation |
|---|---|---|---|---|---|
| 320 to 599 | Yes | Long press, menus, handle | Full screen, grows from the row | Bottom sheet, draggable | C2, C3, C4 |
| 600 to 899 | Yes | Same | Right panel 480 px, slides in, row held | Centre dialog | C2, C3, C4 |
| 900 to 1179 | Touch only | Menus, handle, keyboard | Right panel 440 px, slides in, row held | Centre dialog | C5 |
| 1180 and up | Touch only | Menus, handle, keyboard | Side column, row held | Centre dialog | C5 |

Breakpoints, bottom tabs, edge-to-edge rows, the sticky service header, the floating View button and Bulk edit are as in revision 6. Bulk edit has no row gestures. Assignment rows that show their buttons inline (600 and up) swipe the same way on touch.

### 14.15 Component and state matrix (additions)

| Component | States covered | Renders |
|---|---|---|
| Activity row, planner | Rest, pressed, pressing for long press, swiped right, swiped left, expanded and swiped, being edited | MG-01, 02, 03, 07, T1, T3, D6 |
| Activity row, reordering | Normal, selected, lifted, neighbour shifted, time changed, muted in team view, queued offline, failed | MG-08 to MG-14, T2, D2, D3 |
| Workspace bar | Reordering, with moves, with update waiting | MG-08, 11, 15 |
| Header | Cancel zone, cancel zone active | MG-09, MG-10 |
| Assignment row | Rest, partial, armed, accepting, sending, confirmed, failed, decline revealed, offline | MG-20 to MG-26, MG-30, MG-31, T4 |
| Decline dialog | With reason, reason missing, no reason asked | MG-27, 28, 29, T5 |
| Tip line | Activities, assignments, reduced motion | MG-18, 19, 44 |
| Toast | With Undo at 44 px | MG-05 |
| Transitions (stills from slow motion) | Editor in, editor out, tab, open service, sheet | MG-32 to MG-37 |
| Live | Read-first, editing on, Earlier hidden, volunteer | MG-39 to MG-42 |
| Remote | Quiet change while reading, held while reordering, applied after | MG-15, 16, 17 |

### 14.16 Coverage of the required demonstrations

| # | Demonstration | Where to see it | Check |
|---|---|---|---|
| 1 | Navigation and screen transitions | Tabs, open a service, back. MG-35, 36 | M36 |
| 2 | Dense edge-to-edge timeline | Any service. MG-01 | Revision 6 renders |
| 3 | Expand and collapse | Tap a row | M11 |
| 4 | Right-swipe Edit, left-swipe Duplicate and Delete | MG-01, 02 | M1, M5 |
| 5 | Reveal, dismissal, cancellation | Swipe, then tap elsewhere or Escape | M2, M3, M4, M10 |
| 6 | Shared-element editor | Edit from a row. MG-32, 34 | M36 |
| 7 | Insert, duplicate, delete, Undo | Add below, swipe actions. MG-04, 05, 06 | M6 to M9 |
| 8 | Long-press reordering | Hold a row. MG-07, 08 | M12 |
| 9 | Reordering with time recalculation | Drag. MG-09, 11 | M13, M14 |
| 10 | Cancel and exit | Header drop, Undo, Done. MG-10 | M15, M16, M18 |
| 11 | Reordering in a team view | View: Audio, then hold. MG-12 | M19 |
| 12 | Full-swipe accept | Volunteer, Roster. MG-21 to 24 | M29 |
| 13 | Decline with confirmation and reason | Swipe left on Christmas Eve. MG-26, 27, 28 | M30, M31, M33 |
| 14 | Cancel a decline | Keep assignment | M32 |
| 15 | First-use hint | First visit, or "Show gesture hints again". MG-18, 19 | M37, M38, M39 |
| 16 | Quiet remote updates | Prototype controls, "A remote change arrives", "Someone moves an activity". MG-15, 16, 17 | M20 |
| 17 | Offline, pending, failed, conflict | Connection and Failures controls. MG-13, 14, 25, 30 and revision 6 R6-P21 to P23 | M21, M22, M34, M35 |
| 18 | Live read-first, Earlier, time line | Runsheet tab at 9:47 AM. MG-39 to 41 | M26, M27 |
| 19 | Reduced motion | Motion: Reduced. MG-43, 44 | M40, M41 |
| 20 | Desktop and keyboard | 1440 wide. MG-D1 to D6 | M17, M42, M43, M44 |

Checks M1 to M45 are in `../journey.mjs`, results in `../journey-results.txt`. Motion itself cannot be judged from stills: use the prototype, with Slow motion 4x where it helps.

### 14.17 Assumptions and decisions Rico may change

Unverified, to confirm in the build:
- U1 Real devices. Everything was exercised in one Chromium browser with simulated pointer input. Touch feel on iPhone Safari and Android Chrome, the edge-swipe back gesture of the browser against row swipes at the screen edge, and frame rate on older phones are not verified.
- U2 The springs use the CSS `linear()` easing function and the individual `translate`, `scale` and `rotate` properties. Browsers older than about 2023 need a fallback curve.
- U3 Vibration is not available to web pages on iPhone.
- U4 The intent says the decline reason is mandatory. Revision 5, as stamped, asks for a reason only when that Rock team asks for one. This design keeps the stamped rule and makes the reason impossible to skip when it is asked. If every decline must carry a reason, say so and the list always shows.
- U5 How a held remote order change and your own move combine after Done follows the existing reconciliation rules. No new rule was designed.

Designer's choices:
- R1 A full left swipe on an assignment opens the confirmation directly.
- R2 Each move saves at once, with Undo in the bar, instead of a draft order saved on Done.
- R3 A drag is cancelled by releasing on the header.
- R4 Reordering has menu entries, so a mouse or keyboard user can reach the same state.
- R5 The hint shows both sides, once.
- R6 Local changes no longer use the orange tint, so orange always means someone else changed it.
- R7 The decline reason is a visible list, not a drop-down.
- R8 Bottom sheets get a grabber and can be dragged down.
- R9 Calm mode applies to anyone looking at a running service, not only to read-first.

- Q-S (open for Rico) Modal sheets and the phone editor still cover or dim the bars: the scrim fades over them and a bottom sheet rises over the tab bar. This is revision 6 behaviour and was kept, because a modal that leaves the tab bar live lets a person leave a half-made decision. If the bars must stay fully clear even then, sheets would sit between the bars with the scrim on the body only.
- R10 Under 900 the offline strip on Home, Roster and Services moved from above the page bar to below it, so the bar does not shift when the connection drops (S1).
- R11 The orange row tint on someone else's change (revision 6) is removed (S2). The dot, the change line and the toast remain.
- R12 The separate flying title in the editor transition is removed (S3). The row still opens into the editor and the editor still closes into the row.

### 14.18 Out of scope

- Production code, real Rock or API calls, real save or conflict logic. The prototype simulates them.
- Pull to refresh, swipe between tabs, edge-swipe back, pinch gestures: not in the intent.
- Swipe on service rows, template rows and anything in Bulk edit: excluded by the intent.
- New sync or conflict policy. New permission rules.
- Sound.

### 14.19 Fixture versus required structure

Names, songs, times and the 13 activities are fixtures. Required: the thresholds, sizes, colours, words on controls, spring tokens, the order of each choreography, the states in 14.15, and the rules in 14.9 to 14.13. The poses used for renders (`?do=pose:...`) and the Prototype controls are not part of the design.

### 14.20 Review changes, 2026-12-14 (Rico)

Rico's review, verbatim: "Animations have some flickering. Background colors changing shouldn't be distracting or shouldn't change at all when transitioning states. I want top bar and bottom bar esp on mobile to be more static and only the active pane indicators animating for them."

Three rules were added. Where an earlier line in section 14 disagreed, that line was rewritten to match. The revision 6 base, the gesture rules of Q1-A and the stamped decline-reason rule are unchanged.

**S1 Static bars.** The top bar (page bar and workspace bar), the bottom tab bar and the desktop rail never slide, fade, scale, resize or change colour over time.

- Their content changes in place, at once: title, subtitle, save state, workspace controls.
- The only motion inside them is the mark of the current item: the orange mark under the current tab (rail: beside the current link) and the mark under the current workspace view (Timeline or Bulk edit). Each slides from the old item to the new one on spatial-fast.
- Heights are fixed so a change of screen or state cannot resize a bar. Under 900: page bar 104 px on every tab, workspace bar one height in every state (edit, read-first, live editing, reordering), tab bar 60 px. At 900 and up the workspace bar keeps one height in every state.
- A notice strip (offline, conflicts) appears under the bar. It does not push the bar.
- Controls inside the bars do not scale on press.
- Sheets, the full-screen editor and the scrim still cover the bars, as in revision 6. See Q-S in 14.17.

**S2 Constant backgrounds.** No background, border or text colour is animated anywhere, and a change of state does not recolour a surface.

- Removed: the green "Accepting" wash on a swiped assignment, the sunk-colour settle on an edited row, the 1.6 s orange tint on a row someone else changed (revision 6), the sunk well behind the timeline while reordering, the white fill on a selected or lifted row, the red fill of the cancel zone, the sunk press colour on rows and menu items, the background transition on buttons.
- Kept, because they are information and they switch at once: the swipe action colours under a row (visible only while the row is pulled aside), the elapsed band of a running service, the row being edited beside the tablet and desktop editor panel, the scrim behind a modal sheet.
- Someone else's change is still marked by the orange dot, the change line and the toast.

**S3 No flicker.** Checked frame by frame at 390 x 844 in 4x slow motion over 29 transitions, and at 768 and 1440 over 6. Causes found and removed:

| Cause | Fix |
|---|---|
| Screen bodies moved 28 px sideways. On a phone this widened the page for a moment and the browser zoomed out by about 4% | No sideways travel. The page can no longer be widened by anything in motion |
| Old and new screens were both readable during a change (double text) | Fade through: the old body is gone in 90 ms, the new one starts at 70 ms. Measured overlap: 7% opacity at most |
| The top bar faded and the tab bar slid on entry and on tab change | S1 |
| The editor title flew separately and landed 6 px off, showing two titles | The editor opens and closes as one clipped panel |
| A closing swipe row overshot rest and flashed the action colour of the other side | A closing row stops at rest |
| The loading placeholders vanished before rows staggered in | Fade through |
| Menu items faded in one by one | One fade for the menu |
| The save state rolled in the top bar | Changes in place |
| The workspace bar was 1 to 2 px shorter in read-first and reordering, and the page bar 27 px shorter on Services | Fixed heights (S1) |
| The mark under the workspace view covered the label next to it while moving | The mark sits behind both labels |
| "Reordering · 1 moved" wrapped to two lines on a phone | The count is hidden under 420 px. Undo shows there is a move |
| "Sending to Rock" wrapped the row title on a phone, so the row jumped twice | "Sending" under 480 px |
| A timed re-render (hint, Rock reply, save) could cut an animation short | Timed re-renders wait until nothing is in flight |
| When the page got shorter under a reader at its end, keyed rows animated against the browser's own shift while the rest jumped | That shift is taken out of the row movement |
| Details overlapped the next row while rows spread out after reordering | Details fade in 120 ms after the rows start moving |

New checks: journeys M46 to M52 (bars never move over 24 transitions, no colour animated, page never widened, bar heights constant, the tab mark is the only motion in the tab bar, a closing row never overshoots, fade-through overlap). Frame sheets are in `checks/frames/` on the design branch.

### 14.21 Review changes, 2026-12-15 (Rico)

Rico, in the design pane: "Top bar in home/roster/services should be sticky on top. Then services should not have empty space by the bottom of its top bar." and "\"Editing is off during service\" I need you to hide this when scrolled (not sticky on top),and add an edit button also within the runsheet dotted menu before Share".

| Code | Rule | Detail |
|---|---|---|
| T1 | The page bar of Home, Roster and Services stays at the top while the page scrolls | Every width. Under 900 it is the dark bar, 104 px. At 900 and up it is the title block on the page ground, 115 px, spanning the pane beside the rail, with a 1 px rule under it. The empty Runsheet tab and the no-access page use the same bar. Nothing in it moves (S1 still holds) |
| T2 | The offline strip stays with the bar | Under 900 it sticks directly under the page bar. At 900 and up it is above the title as before and scrolls away |
| T3 | Services has a second line like Home and Roster | With one campus: "Manila campus" (revision 6). With several: "8 services you can open", the count of services in the chosen campus that are not archived. Loading, empty and error keep "Manila campus". The bar is 104 px on every tab, with no empty band |
| T4 | Under 900, "Editing is off during the service" is not part of the fixed header | The row (message, other editors, Edit) sits directly under the header and scrolls away with the runsheet. A running service opens at the current activity, so the row is usually already out of view. The header while reading is one row, 61 px. At 900 and up nothing changes: Edit stays in the header row, which costs no extra height |
| T5 | Edit is in the More menu | First item, before Share, pencil icon, label "Edit". Shown to a planner while reading a running service, at every width. It does what the Edit button does: editing turns on, the reading position is kept, focus moves to Finish editing. It is not shown while editing, for upcoming or past services, for templates or for volunteers. "Turn on Edit for more actions." stays at the foot of the menu |
| T6 | Turning editing on or off changes the header height in one step on a phone | 61 px while reading, 128 px while editing (title row plus the Timeline / Bulk edit row). There is no tween. The reading position of the runsheet is kept. This is the one place a bar changes size, and it follows from T4 |

Order under 900 with a strip showing: header, offline or conflict strip (both fixed), then the reading row (scrolls).

Markup note for engineering: the prototype renders the reading row twice, once in the header (shown at 900 and up) and once under it (shown under 900), and focus goes to the copy that is on screen. A build may render one.

New checks: journeys M53 to M56. M46 and M49 were rewritten for T6.
