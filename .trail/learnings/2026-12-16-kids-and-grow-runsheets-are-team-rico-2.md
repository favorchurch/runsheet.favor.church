---
title: "Kids and Grow runsheets are team-only: Captains lose access, the whole Manila Grow Team keeps Grow"
author: Rico
date: 2026-12-16
branch: docs/trail-learning-smoke-1215
cost: { minutes: 119, tokens: 480397 }
id: l-c3709656
scope: repo
status: active
replaces: l-fe51ff96
src: agent
touches:
  - src/lib/runsheetChannelAccess.ts
  - src/lib/runsheetAccessPolicy.ts
  - src/lib/runsheetChannelAccess.ts
  - src/lib/runsheetAccessPolicy.ts
---

## Decided
Kids and Grow runsheets are team-only (Rico, 2026-12-16, issue 189). Besides the team itself, they stay open to "Staff, pastors, team leaders, department heads, events team". Plain Ministry Team members of other teams lose them. Captains are not team leaders, so they lose them too. For Kids, the whole campus Kids Ministry Team counts as the team, rostered or not. For Grow, the whole Manila Grow Team counts the same way. Nobody gains edit rights. Sunday, Youth and Other runsheets keep campus-wide access for every Ministry Team member.

## Tried and ruled out
- Leaving the campus editor/viewer rule ahead of the team check (the old behaviour): it let any same-campus planner open team runsheets.
- Dropping every non-team role except global admins: Kids runsheets would have had no editor outside global admins.
- Counting Captains as team leaders: proposed, and Rico said no. Rock does not mark Captain as a leader role either.

## Watch out
- The list of leader roles used when the Rock lookup fails once included Captain. The team check excludes Captain on both paths, so a failed lookup cannot let Captains in.
- "Department heads" is read as Department Admins (Overall Heads are already team leaders), and "events team" as the whole Events Team, not only its heads.
- Rock group 4 is a global edit group and keeps access.
- The change removes access people had, so who loses which runsheets must be shown to Rico before such a change merges.

In the code:
- Rule mapping: G global edit groups; K1 GroupType 28 Org Chart staff at the campus; K2 DEPARTMENT_ADMIN_VIEW_GROUPS (57919, 57920, 57921, 103375); K3 GroupType 23 leader roles (IsLeader, fallback 20, 55, 75, never 69 Captain); K4 Events Team members (19109, 32929, 33310); KT Kids Ministry Teams and their subgroups (19098 MNL, 19103 BNE, 81535 SEL); GT the MNL Grow Team and its subgroups (19108).
- src/lib/runsheetChannelAccess.ts (canViewRunsheetChannel, canEditRunsheetChannel), src/lib/runsheetAccessPolicy.ts.
