---
title: All Events Team members and staff can edit their own campus runsheets
author: Rico
date: 2026-12-19
branch: feat/runsheet-edit-access-1220
cost: { minutes: 48, tokens: 263753 }
id: l-1a20a5aa
scope: repo
status: active
replaces: l-c3709656
src: agent
touches:
  - src/lib/runsheetAccessPolicy.test.ts
  - src/lib/runsheetChannelAccess.test.ts
  - src/lib/runsheetAccessPolicy.ts
  - src/lib/runsheetChannelAccess.ts
  - src/types/AuthUser.ts
  - src/server-actions/internal/rockResolveAccess.ts
  - src/server-actions/sessionCache.ts
  - src/server-actions/internal/rockResolveAccess.test.ts
  - src/server-actions/sessionCache.test.ts
  - tests/unit/scripts/audit-runsheet-access.test.ts
---

## Decided
Every Events Team member edits their own campus runsheets, whatever their role (Member, Captain, role 75, Overall/Unit Head). Rico, 2026-12-20: "Let all Events Team members edit" and "even staff should be able to edit", own campus only. This supersedes "nobody gains edit rights" from the 2026-12-16 team-only decision. Kids and Grow stay team-only for viewing exactly as decided then: staff, pastors, team leaders (never Captain), department heads, the whole Events Team, plus the campus Kids team or Manila Grow team.
Staff already edited their own campus through the Org Chart (GroupType 28 under the campus roots 32893, 32898, 32902). The one staff gap was staff whose Rock primary campus is unset or the Global data campus (id 5). The home-campus fence refused them everything. They now get their single Org Chart staff campus as home. A known primary campus always wins.

## Tried and ruled out
- Granting Rock Auth rows: not needed. The app writes with its own Rock key, and edit rights are decided in the app's access policy.
- Matching staff by the rock-mcp security-role names: the runsheet resolver already covers the same people through GroupType 28 ancestry. A prod read on 2026-12-20 showed 86 of 88 staff already able to edit.
- Adding Department Admins to edit: they are "staff-like", but Rico's Dept Admin decisions (DA3) list no runsheet edit, so they stay view-only.

## Watch out
- Volunteer Staff (BNE, SEL) sit under the campus roots and already edit. Rico's "Volunteer Staff excluded" note never removed that. Narrowing it would take access away, so ask Rico first.
- The session cache key went from v7 to v8 so cached sessions pick up the new claims at once.

In the code:
- src/lib/runsheetAccessPolicy.ts: Events Team canEdit no longer checks roles. staffCampuses is new.
- src/server-actions/internal/rockResolveAccess.ts sets access.staffHomeCampus. src/lib/runsheetChannelAccess.ts runsheetHomeCampus falls back to it only when the primary campus is not MNL, BNE or SEL.
