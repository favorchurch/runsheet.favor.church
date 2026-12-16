---
title: "Kids and Grow runsheets are team-only, with staff, pastors, team leaders, department heads and the events team kept"
author: Rico
date: 2026-12-16
branch: docs/trail-learning-smoke-1215
cost: { minutes: 1, tokens: 1617 }
id: l-fe51ff96
scope: repo
status: active
src: agent
touches:
  - src/lib/runsheetChannelAccess.ts
  - src/lib/runsheetAccessPolicy.ts
---

## Decided
Kids and Grow runsheets are team-only (Rico, 2026-12-16, issue 189). Besides the team itself, they stay open to "Staff, pastors, team leaders, department heads, events team". Plain Ministry Team members of other teams lose them. For Kids, the whole campus Kids Ministry Team counts as the team, rostered or not. Nobody gains edit rights. Sunday, Youth and Other runsheets keep campus-wide access for every Ministry Team member.

## Tried and ruled out
- Leaving the campus editor/viewer rule ahead of the team check (the old behaviour): it let any same-campus planner open team runsheets.
- Dropping every non-team role except global admins: Kids runsheets would have had no editor outside global admins.

## Watch out
- "Department heads" is read as Department Admins (Overall Heads are already team leaders), and "events team" as the whole Events Team, not only its heads.
- Rock group 4 is a global edit group and keeps access. The "group 4" in Rico's message meant the plain-members bucket (B4).
- The change removes access people had, so who loses which runsheets must be shown to Rico before such a change merges.

In the code:
- Rule mapping: G global edit groups; K1 GroupType 28 Org Chart staff at the campus; K2 DEPARTMENT_ADMIN_VIEW_GROUPS (57919, 57920, 57921, 103375); K3 GroupType 23 leader roles (IsLeader, fallback 20, 55, 69, 75); K4 Events Team members (19109, 32929, 33310); KT Kids Ministry Teams and their subgroups (19098 MNL, 19103 BNE, 81535 SEL).
- src/lib/runsheetChannelAccess.ts (canViewRunsheetChannel, canEditRunsheetChannel), src/lib/runsheetAccessPolicy.ts.
