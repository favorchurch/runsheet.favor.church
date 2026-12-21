# Implementation mission: #335 Open Runsheet button and read-only Team grid

Written by the designer after the Gold Stamp. This file is self-contained.

## Intent and stamp
- Original mission, unchanged and authoritative for intent: favorchurch/runsheet.favor.church#335 (locked decisions 1-8, Rico 2026-12-20). Do not reopen them.
- Gold Stamp: see STAMP.md in this folder. Revision manifest sha256 4f320c4c07e8c604856d743149e934cf751c526fdb8dbb2252b7ef73a89d23b8, navigation N1, approved by Rico on 2026-12-20.

## The target
- Open \`index.html\` (state list with renders) and \`mock.html#<state>\` (live). Resize to 390px for phone. Reference renders are in \`renders/<state>-1280.png\` and \`-390.png\`. The written rules are in SPEC.md, sections 1 and 2.
- In-scope states: every state in index.html except \`rs-n2-team\` and \`rs-n2-mine\`. Those were the rejected N2 option.
- Fixture names, teams, counts and photo tiles are stand-ins. Real Rock data may differ without a redesign. What must match is structure, type, colour, spacing, order, copy and states.

## Acceptance criteria (observable)
1. **MyAccount, Page 240.**
   - The green Open Runsheet button sits in the Coming up header, before "Full schedule ↗", at desktop widths. At 991px and below it gets its own row under the header.
   - Spec per SPEC section 1: colours, 13px/800, 9px radius, 36px (44px phone) height, 18px Runsheet icon, " ↗" suffix, hover, pressed and focus states.
   - It shows only for active Ministry Team members and is hidden otherwise.
   - The link is https://runsheet.favor.church/roster?view=team.
   - Nothing else on the page moves (D8).
2. **Internal Home, Page 12.**
   - The same button sits in the Schedule Toolbox panel heading, using Page 12's square 2px ink frame and lift-on-hover. It wraps under the title at 991px and below.
   - Same visibility rule and target as MyAccount.
3. **Runsheet Roster for viewers** (volunteers and team members without edit rights, plus non-leader staff for every team at their campus):
   - Tabs "My roster | Team grid", with a muted eye "View only" label at the right on the Team grid view only.
   - The filter row holds the team, then the pager.
     - One team shows as static bold text.
     - Several teams use the existing Team select.
     - Staff get one optgroup, "<Campus> teams".
   - The pager is ‹ [d Mon – d Mon] › with 44px buttons. It covers 6 weeks from today, with no limit back or forward. "Today" appears when the window is not the current one.
   - The matrix uses the leader matrix CSS and DOM order, with these differences:
     - service columns 160px minimum
     - header note "N open" or "All filled"
     - no buttons, pencil, hover ring or Edit in cells
     - 24px photo or initials per person
     - "You" in place of the viewer's own name
     - declined people muted with a quiet Declined tag, never red
     - "Open" in accent text on accent-soft where no one is accepted or pending, with any declined person listed under it
   - Phone: the board runs edge to edge and only the matrix scrolls sideways.
   - At 1180px and up the My roster calendar sits beside the grid. Staff with no assignments get no calendar.
   - States:
     - loading skeleton
     - error with Try again
     - empty window with the exact copy in SPEC
     - offline strip, with Team select and pager disabled
   - The landing state from the button follows SPEC section 2: next-assignment team, current window.
4. **My roster** for viewers is unchanged apart from the tabs. With tabs present the header subtitle drops, as on the leaders' My roster. Accept and decline still work.
5. **Leaders and editors:** pixel-identical to today (state \`rs-leader\` is the live DOM). No photos are added for them.
6. **Read-only means read-only.** Viewers get no control that writes, and no disabled teaser controls. The server must refuse viewer writes whatever the UI does. Add access-policy tests for this.

## Engineering scope and freedom
- Repos:
  - favorchurch/runsheet.favor.church: roster access scope for viewers, viewer grid, pager, photos.
  - favorchurch/rock-pages: \`pages/external/myaccount/group_names/blocks/myaccount-masthead.lava\` decorateSchedule(), and the Page 12 Schedule Toolbox (\`pages/internal/home/chrome\`, \`pages/internal/home/myaccount\`).
- Engineers choose architecture, data loading, Rock queries, photo source and caching, permissions plumbing and tests, within existing rules. Do not copy the prototype's mock JS.
- Photo access must follow Rock's existing person photo rules. If Rock refuses a photo, use the initials fallback.
- Follow AGENTS.md testing tiers. Capture equivalent 1280 and 390 renders of every in-scope state through the fixture gallery (/dev/v3) and compare them side by side with \`renders/\`.

## Authority and stopping point
- No build starts until main relays Rico's take for #335. Without a take, the work stays parked.
- Work on preview first: preview.runsheet.favor.church and rock-preview.favor.church.
- No merge, no prod deploy and no rock-pages apply to prod (rock.favor.church Page 240 or Page 12) without Rico's explicit words for that exact action.
- Independent review by someone other than the author is required: one engineering review and one visual review against \`renders/\`. Final design acceptance is Rico's alone, tied to the reviewed implementation revision.
- **Mismatch rule:** if a target cannot be built as stamped, for a technical, data or accessibility reason, stop that slice. Record the evidence and send it back to the designer. A changed target needs a new Gold Stamp. Independent slices continue.
