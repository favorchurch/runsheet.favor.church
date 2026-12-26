# Issue 543: four additions to Runsheet

Revision R1, base origin/main 897896f2. Status: GOLD STAMPED 2026-12-26 10:48 by rico-mode main (marathon mode, not Rico's own stamp), with corrections S1 to S7. Record: STAMP.md. Four separate parts. Each can be built and go live alone.
The corrections are written into the text below and marked S1 to S7. The pictures were not made again, so **where a picture and this text differ, the text is right.**
Designer: Opus 5.6. Pictures at 390, 820 and 1440 for every scene are in `evidence/`, named scene-width.

## Rico's words (issue 543)
1. "there should be a "copy from another service" (not just to another service)"
2. "a way to client-side filter services (thin line). Perhaps keywords taken from the next items clickable to filter (eg. Presence). The whole search shouldn't take more than one line."
3. "global services & runsheets should show up on all campuses but with a different color (like a contrasted variant)"
4. "One should be able to set "prep start time" of the runsheet, which is basically the time of start that is not the start time of the event. Currently I see it being 1hr behind (eg. 8pm event shows 7pm prep start time) but this should be editable per event not fixed at 1hr"

---

## A. Copy rows from another service

**Where.** In the service menu (•••), right under "Copy rows to another service". For people who can edit this runsheet, with Edit on while it is live. Not on a view-only runsheet.

**Three steps in one sheet**
1. Choose the service: Same day, Coming up, Earlier (newest first, 6 shown, then "Show more"). One press goes on.
2. Choose the rows: "All 15 rows" or one by one, up to 100. Each row shows its length and song title. "Include people assignments" is off, as in Copy to.
3. See where they land: every row says its place and time here, "Row 14, starts 10:46 AM". Then Copy rows.

**The count beside Copy rows (S1)** adds up to the chosen rows and says what will really happen: "2 new, 1 updated, 2 kept as they are". New: the row is added. Updated: at least one thing in the row will change. Kept as they are: every other chosen row, also one marked Differs with no Replace box ticked. Ticking a box changes the count at once: "2 new, 2 updated, 1 kept as it is". A part that is zero is left out.

**Rules, the same as Copy to**
- New rows go at the end, in their order. A row with the same title keeps its place.
- What is empty here is filled. What is different here changes only when its Replace box is ticked.
- Nothing is copied before the last step. If someone changes either runsheet in between, it asks for a new preview.

| Comes along | Does not |
|---|---|
| Title, length, song, detail, team notes, section headings and their set times | Start times (they follow from where the row lands), key roles, roster, preacher notes |
| People, only when ticked | The link to the other service: later changes there do not follow |

Songs show by title. If a title cannot be loaded, the number shows (issue 508).

**Two differences from Copy to**
- The source may be any service of the campus on any date, not only the same day. Copying in from last week is the main use.
- The source only needs view access. This runsheet needs edit access. The server checks both on every step. A Kids or Grow runsheet is listed only for its own team.

**States:** loading, not loaded with Try again, no other service, source without activities, copying, partly copied (what went in, what did not, row put back), live warning, offline ("Needs a connection").

---

## B. Filter services

**One line, 44 px high at every width, also at 390.** It replaces the search box, the type list and the "Show archived services" row, so the screen loses up to two rows. New service keeps its place.

- Left: a filter box. Right: words to press. The line never wraps. Words that do not fit scroll sideways and fade at the edge. There is no "more" button.
- **Clear button (S2):** while the box holds text, a small x stands at its right end, 44 px to press. It empties the box, keeps the chosen word and leaves the cursor in the box. Escape does the same. Only this x shows, not the browser's own.
- **Which words:** the words in the names of the services that are coming up, in the order they come up. Left out: the campus code, dates, numbers, small words, and words such as service, session, night, hour, class and Favor.
- Words that always mean the same services become one chip ("Christmas Eve"). No two chips give the same list. A word that every service has is left out.
- **How many:** 8 at most. With fewer than 2 useful words there are no chips, only the box.
- One chip at a time. Pressing it again takes it off. Typing narrows the chosen chip.
- Typing matches name, time, date, type and the second line, so "kids", "7PM" and "24 December" work. This replaces the type list. "global" finds every Global row, whatever its name (S4).
- Planners get "Archived" as the last chip. It shows past services only. Before, they were added under the list.
- **Nothing found:** "No services match “retreat”." and Clear filter.
- **Address:** `?show=presence&q=7pm`. Pressing a chip is one step for Back. Typing is not. Opening a service and going Back brings the filter back, also after a reload.
- It works on the list already loaded. No new request, so it also works offline.
- While the list loads, the line holds its place. When the list failed, there is no line.
- After a campus change a chip that campus does not have is ignored. The typed text stays.
- The same line replaces the search box under the menu entry Global.

---

## C. Global on every campus

**The look.** The row turns dark: the navigation colour of the theme with light text, deep green in Rosemary and near black in Classic. It carries a mark, a globe with the word "Global", so it also reads as Global without colour. The same mark sits on the Home card and first in the second line of the runsheet's header, so a phone never cuts it off.

**The runsheet's header on a phone (S5)** shows the full title, "Global Prayer Night", and its time and date next to the mark. Nothing of these is cut off. The room comes from the "Updated 9:46 AM" label: its tick and "9:46 AM" are enough there. A screen reader still hears "Updated". Words that say something is not saved (issue 542) stay in full.

**Where**
- Services, in every campus's list, at its own date among the other services.
- Home, as a card on its date. If a Global service is the next one, that day is the next service day, as for any midweek service.
- The menu entry Global stays for those who have it today. New Global runsheets are made there. An event with no runsheet yet shows only there.

**Times.** The list and Home show the campus clock, and outside Manila also the Manila time in orange: "8PM" with "6PM MNL". The date is the date at that campus. End times in the Services list use the same short form on every row, Global or not: "ends 11:46AM", "ends 1PM" (S3).

**What a viewer may open.** The whole runsheet, read only: activities, times, people, songs, detail, team notes and key roles, as in a service of their own campus. Also Share, Export PDF and Compare. No preacher notes, no version restore, no editing, no creating.

**Who gains access.** Everyone who may see their campus's services today: staff, Events Team and Ministry Team members of all three campuses. People who only see the one service they are rostered on do not gain it. Editing and creating stay exactly as they are.

**Server checks that change. This is an access widening. rico-mode main said yes to it on 2026-12-26, for exactly C1 to C5:** viewing only, for people who may already see their campus's services. No editing, no creating, no preacher notes, no menu entry for new people, and nothing for people who only see the one service they are rostered on. Each limit has a test. Undo: revert the PR, no data changes.
| # | Where | Today | Change |
|---|---|---|---|
| C1 | `canViewGlobalRunsheet` (src/lib/runsheetChannelAccess.ts:182) | Editors, Global Staff, all-campus people, or rostered on that event | Also anyone with the editor or viewer role whose `runsheetViewCampusScope` is not empty |
| C2 | `hasBlanketGlobalView` (same file, :166) | Also decides the Global menu entry and the event list | **Must not change.** Put the new rule beside it, or everyone gets the menu entry |
| C3 | `listServices` (src/server-actions/v3/services/listServices.ts:75) | Skips every Global runsheet, and its campus filter drops rows without a campus | Keep those the person may view, with date and time turned to the campus clock |
| C4 | `fetchAllRunsheetChannels` | Does not read the "still being filled" marker | Read it, so a half-made Global runsheet is never listed |
| C5 | `readLiveNavigation` and `readLiveWindow` | Need the runsheet to belong to the campus | Accept Global, with the live check on Manila time, so Home shows Live |

C1 also reaches every other place that uses the same check: opening by link, PDF export, Compare, roster names on the runsheet, the classic view's list and the Runsheet connector (src/mcp). That is intended. The build proves each with a test: viewer yes, edit no, create no, preacher notes no, menu entry for new people no, rostered-only person no, other events no.

**States:** a campus with only Global coming up, live, offline (Home). There is no extra request, so there is no separate loading or error.

---

## D. Prep start time

**Where the one hour comes from.** `parseStartTimeFromRunsheetName` in src/lib/runsheetTime.ts:48-49 takes the time in the runsheet's name and subtracts 60 minutes. It is used whenever the runsheet has no start stored. Nothing in the new Runsheet can store one. The classic view's Start field can.

**Where it is stored. No new Rock field.** The place exists: `ForeignKey` on the runsheet's content channel, a clock such as "7:30:00 AM". The classic view writes it, and the new view, PDF, Home and the live check already read it. Nothing stored keeps meaning 1 hour before, so no existing runsheet changes. The event's time and its Rock schedule are never written.

**Shown** as the first line above the activities: "Prep starts 8:00 AM, 1 hr before 9:00 AM". In the Table from 900 it sits in the always visible bar at the bottom beside "Planned end". In the Table below 900 the same line stands above the column header, as in Cards, and scrolls away with Key roles. It is not at the foot there (S6). Everyone sees it. Those who may edit the runsheet press it.

**Changed** in a small sheet with one time field, Cancel and Save. Before saving it says: how long prep is, how far everything moves, which activity falls on the event's start, and the new planned end.

**The activities.** All move together by the same amount. Lengths and order stay. Set end times of section headings move along (condition 8 of the 309 stamp). To keep the welcome at 9:00 AM after an earlier prep, lengthen or add a prep activity. The line "At 9:00 AM" shows when that is needed.

| Case | Rule |
|---|---|
| New service | 1 hour before, as today. Not asked in the New service sheet |
| Duplicate, and Create for several dates | Keeps the same distance to the event. Today Duplicate always goes back to 1 hour (src/v3/actions/server/duplicateService.ts) |
| Together with the event | Allowed: "together with the service" |
| Later than the event | Refused under the field. Save stays off |
| Event just after midnight | A prep clock is the last such time before the event, up to 12 hours. 11:30 PM before 12:30 AM is the evening before, and its date shows: "Prep starts 11:30 PM on Thu 31 Dec, 1 hr before 12:30 AM" |
| Runs past midnight at the end | Allowed. The planned end shows its clock time |
| Live | Allowed with Edit on. The sheet says that everyone sees it when you save |
| Template or a name without a time | "Starts 8:00 AM", no distance |
| Global | Shown on the campus clock. The sheet adds the Manila time in orange. Stored in Manila time |
| Someone else changed it meanwhile | Both times show: Keep mine, or Use Paolo's (the other person's first name) |
| Offline | Plain text, cannot be changed. If the connection goes while the sheet is open, the typed time stays and Save is off until it is back |

After saving: a message with Undo, and one entry in the version history.

**This replaces "Change start time" of the stamped 309 design** (A2 there). rico-mode main said yes to this on 2026-12-26. The conditions of 309 numbered 2, 4, 5, 7, 8 and 9 still hold. Changed: it is a visible line instead of a menu entry, it has Cancel and Save, and a runsheet may end after midnight. "Reset to template" of 309 is untouched.

**Build notes**
- Live runs from the prep start, as today. For prep on the evening before, `servicePhase` (src/v3/live-edit/lifecycle.ts) must start on that evening. Today it would wait until 11:30 PM of the event's own date.
- After midnight the same function reads "Ended" while the last activities still run. Fix both together.

---

**What the pictures do not show:** plain-text prep while there are unsaved changes (M6), the version history entry, and the corrections S1 to S6.

---

## Where this meets Save and Cancel (issue 542)
Compared on 2026-12-26 with the stamped 542 design: R1, commit 829c98f0, with its corrections B1 to B5 (S7). If something here and that design differ, that design is right.
| Place | What happens here |
|---|---|
| M1 Prep sheet | One value with its own Cancel and Save, like 542's activity editor. It is not part of the Table's one Save |
| M2 Leaving the prep sheet with a changed time | X, Escape, outside and Back ask: Keep editing, Discard, Save. Focus starts on Keep editing. If that Save fails the person stays. Cancel closes at once, without asking, and shows "Change to the prep start discarded · Undo" for 10 seconds. Undo opens the sheet with the typed time. Closing or reloading the tab shows the browser's warning, and the typed time is kept on the device and offered again, as 542 does for every draft |
| M3 Prep changed by someone else meanwhile | Shows both: Keep mine, Use Paolo's. Save stays off until one is picked |
| M4 Prep not saved | "Could not save the prep start." The typed time stays and the button reads Try again |
| M5 Copy rows from | Its last step is the save, and one copy is one version. While changes wait for Save, the menu entry is off and says "Save first". 542's list of ways out does not name copying, so this stays as pictured |
| M6 Prep while there are unsaved changes | Plain text, cannot be pressed, in the Table and also in Cards while moved rows wait for Save. From 900 542's bar sits on top of the bar that holds prep, so prep stays visible. Below 900 542's bar sits above the tab bar and does not meet the prep line (S6) |
| M7 The note in the Table's bottom bar | 542's text: "Same plan as Cards. Nothing is stored until you save." |
| M8 Undo | The Undo in the message after a prep change or a copy takes it back at once, in both views. Later, a copy is one step in the shared undo and follows 542: at once in Cards, as an unsaved change in the Table. Prep is never part of the Table's unsaved changes, so its step is also taken back at once in the Table, and Undo does not go past it while changes wait for Save |

## v1 parity
| Classic view | Here |
|---|---|
| Start field on the sheet | Prep start line and sheet |
| Search and type list on Services | Typing and chips on one line |
| Copying changes | Copy to stays, Copy from is new |

## Checked
On 2026-12-26, 10:10 to 10:45, on the prototype with made-up data, next dev and headless Playwright.
- 68 checks pass in Chromium and the same 68 in WebKit: `evidence/checks.json`, `evidence/checks-webkit.json`.
- 67 scenes at 390, 820 and 1440, 201 pictures. No page is wider than its screen and no page error. Both looks for the main screens, and the largest text size for B and D.
- B: one line of 44 px at 320, 390, 820 and 1440, also while typing. Reload, Back and Forward keep the filter. The line does not move when the list arrives.
- C: text contrast on the dark rows and marks is 4.5 or more. The mark is whole in the phone header.
- D: Cancel, Undo, Enter, Escape, Back, Keep editing and Discard do what the text says.
- A: new rows say where they land, songs show by title, the phone menu keeps clear of both edges.

## Not checked
- N1 A real phone, a screen reader, and touch with a finger.
- N2 The server side. The access changes of C, the storage of D and the copy of A are described from the source, not run. The prototype saves nothing.
- N3 A new preview after someone else changes a runsheet during a copy (A), and a campus change with a filter on (B). Both are written rules only.
- N4 The app's own tests and a production build. None were run.

## Pre-show checklist
| Item | Result |
|---|---|
| W1 Built from the current app | Yes. The real app from 897896f2 with a small patch |
| W1 Every breakpoint | Yes. 390, 820 and 1440 for every scene |
| W2 Every surface | A: menu and sheet. B: Services. C: Services, Home, runsheet header. D: Cards and Table shown. PDF and Compare read the same stored start and are not pictured |
| W3 No extra chrome | B removes the type list and the archived row. D adds one line |
| W4 v1 parity | See the table above |
| W5 Platform conventions | Back, address, Escape and Enter checked |
| W6 State at a glance | Live shows on the Global card on Home |
| W7 Favor's conventions | Campus codes and MNL time. The runsheet writes "8:00 AM" and lists write "8PM" and "ends 1PM" (S3) |
| W8 Density | Nothing gets larger. B saves up to two rows |
