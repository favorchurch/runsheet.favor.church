# #335 Design prototype: Open Runsheet button and read-only Team grid

Status: AWAITING GOLD STAMP. Designer: Claude Opus 5.5 (medium). Rico designated Fable 5.2 medium for this stamp and approved the Opus substitution on 2026-12-20 ("proceed on Opus 5.5 medium, note the substitution on the receipt").
Mission: favorchurch/runsheet.favor.church#335 (locked intent F1-F5, Rico 2026-12-20). Brief: rico-mode/state/briefs/myaccount-team-view-gold-stamp-1220.md.

Open \`mock.html#<state>\` in a browser. \`index.html\` lists every state, and \`renders/\` holds PNGs at 1280x900 and 390x844.
Base: the Runsheet screens reuse the live leader Team grid DOM and CSS, captured from the local fixture gallery (/dev/v3/RL-*) on branch feat/classic-save-cell-locks-253 (HEAD b4aa18ae). The MyAccount and Page 12 mocks restate the host tokens from rock-pages (cbbc666a): myaccount-masthead.lava and page12-cream-chrome.css.

## Decisions for Rico

- **N (navigation, D5): how viewers reach the Team grid inside Roster.**
  - **N1 (recommended):** viewers get the leaders' sibling tabs, cut to two: **My roster | Team grid**. Member schedule stays leader-only. This reuses the shipped pattern, with no new component.
  - **N2:** viewers get no tabs. My roster gets a "Team grid" link beside its filter, and the Team grid gets a "‹ My roster" back link.
- **P (photos):** viewers see a 24px photo per person, as the intent asks. Leaders keep today's grid with no photos ("leaders keep exactly what they have"). If you want photos for leaders too, that is a separate change and needs its own stamp.

## 1. Open Runsheet button

| | MyAccount (Page 240) | Internal Home (Page 12) |
|---|---|---|
| Where | "Coming up" header, right side, before "Full schedule ↗". At 991px and below, a row of its own under the header, above the toolbox card. | Schedule Toolbox panel heading, right-aligned on the title line. It wraps under the title at 991px and below. |
| Look | Fill #24583f (Runsheet --ok green), text #fffefa, Arial 800 13px, 9px radius, padding 8px 16px 8px 12px, min-height 36px (44px at 991px and below). 18px Runsheet icon (runsheet-icon-on-dark.svg), label "Open Runsheet", trailing " ↗" like the page's other links out. | Same green, label and icon. Page 12 frame: 2px #121411 border, square, FavorSans 700 13px, padding 6px 14px 6px 10px, min-height 36px (44px at 991px and below). |
| Hover | #1d4732 | 2px 2px 0 ink shadow and a 1px lift, like Page 12's other buttons. No lift with reduced motion. |
| Pressed | #163826 | Fill #163826, no shadow or lift |
| Focus | 3px #0769a7 outline, 2px offset (MyAccount ring) | 3px #0077a4 outline, 2px offset (Page 12 ring) |
| Shown when | The person is an active member of at least one Ministry Team, which is Runsheet's sign-in rule. Otherwise it is hidden, never disabled. | Same |
| Target | https://runsheet.favor.church/roster?view=team, same tab. A signed-out person goes through Runsheet sign-in and returns to it. | Same |

Contrast: #fffefa on #24583f is 8.1:1.

## 2. Read-only Team grid (viewers)

Viewers are volunteers and every team member without edit rights. Non-leader staff are viewers too, with every team at their own campus.

- **Landing from the button:** Roster, Team grid view, today's 6-week window. The team is the team of the viewer's next assignment, or else their first team alphabetically. Staff with no team of their own land on the first team at their campus.
- **Tabs row:** N1 tabs, plus a muted "View only" with a 16px eye icon at the right end, on the Team grid view only. It is a label, not a control.
- **Filter row:** team, then the 6-week pager.
  - One team: the team name as bold 16px text, not a select.
  - Several teams: the leader's Team select, same size.
  - Staff: the Team select with one optgroup, "<Campus> teams", listing every team at their campus alphabetically.
  - Viewers never get a campus menu. A volunteer whose teams span two campuses gets the leaders' campus menu under the same rule as leaders.
- **Pager:** 44px ‹ and › icon buttons around the window label "20 Dec – 24 Jan" (15px bold, 13px in containers of 490px and below). There is no limit back or forward. When the window is not the current one, a "Today" link button (--link colour) follows the pager and returns to the current window. "Previous 6 weeks" and "Next 6 weeks" are the aria-labels. The label is aria-live polite.
- **Matrix:** the leader matrix, with the same sticky Position column, date group header and time header.
  - Differences:
    - service columns are 160px minimum (leader 132px) to fit photo, name and status
    - the header note says "N open" or "All filled" in place of "N gaps"
    - cells are never buttons, with no pencil, hover ring or Edit
    - past windows use the leader's past styling (v3-lr-old), with "Past" in the header note
  - Per person: 24px round photo, or initials on --sunk in --muted 10px bold. The name is 13-15px bold. Below it sits the status tag (Accepted ok / Pending warn), as on the leader grid.
  - The viewer's own entries show "You" in place of their name (the full name stays in the accessible name), so their own slots are easy to find.
  - **Declined:** the person stays in the cell. Name in --muted regular, photo at 55% grey, and a quiet "Declined" tag with the x-circle icon in --muted, not red.
  - **Open:** a position with no one accepted or pending shows "Open" in --accent-text bold on --accent-soft, as for leaders. A declined person in that position is listed under "Open".
  - Phone: the board touches the screen sides (D1) and only the matrix scrolls sideways, as for leaders.
  - At 1180px and up, the My roster calendar sits beside the grid, as for leaders. Staff with no assignments get no calendar aside.
- **States:**
  - Loading: the leader skeleton.
  - Error: "Couldn’t load this roster" / "Check your connection, then try again." / Try again.
  - Empty window: "No services in these 6 weeks" / "<Team> has nothing scheduled in Rock from <start> to <end>." The pager stays usable.
  - Offline: the existing strip, "Offline. Showing what was last loaded at <time>." Team select and pager are disabled (title "Reconnect to see other weeks"). The loaded grid stays readable.
- **My roster:** unchanged for viewers, including accept and decline. With N1 it gains the tabs, and the header subtitle drops, as on the leaders' My roster.
- **Leaders and editors:** unchanged. See state rs-leader (the live fixture DOM).

## 3. Out of scope

- The Rock /Schedule "Team Roster" box (block 1887) is not redesigned.
- Member schedule for viewers is not in the intent.
- Who counts as staff or a leader is engineering's job, under the locked intent.
- Photo URLs and privacy rules for photos follow Rock's existing person photo access. That is for engineering to confirm.
- Dark mode: Runsheet V3 has none.
- MyAccount navbar, profile and stock toolbox internals are unchanged. Toolbox cards in the mock are stand-ins.

## 4. Fixtures

Names, teams and assignments are invented. Photo tiles are drawn stand-ins for Rock profile photos.

## Inspection record

Rendered with Playwright Chromium at 1280x900 and 390x844 for every state in index.html, and looked at by the designer. No page errors were thrown. Not verified:
- screen reader output
- real Rock photos
- Safari or WebKit rendering
- 768px and 1024px widths (the layout uses the leader grid's existing breakpoints)
- interaction beyond static states: the prototype is hash-driven, and its buttons do not navigate
