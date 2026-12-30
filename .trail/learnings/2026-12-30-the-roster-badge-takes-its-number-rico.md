---
title: "The Roster badge takes its number from reads the pages already make, and other pages ask once and keep it five minutes"
author: Rico
date: 2026-12-30
branch: feat/roster-badge-654
cost: { minutes: 1, tokens: 4009 }
id: l-4be9ec59
scope: repo
status: active
src: agent
---

## Decided
The Roster badge's number comes from the roster read Home and Roster already make. Other pages ask once after they are on screen, and the answer is kept five minutes per person. Reason: the badge must not slow the first paint or add Rock reads to a repeat open.
Each kept number carries the person's version, and an answer moves the version, so a read already under way cannot bring the old number back.
The badge has dark ink on the orange accent.

In the code: useRosterCount.ts, rosterCountCache.ts, GET /api/v3/me/roster-count, tokens --count-bg and --count-ink.

## Tried and ruled out
- A server action for the count: Next runs a page's actions one at a time, so it could hold up a save.
- White, or the dark navigation green, on the orange: both are under 4.5:1.
- Next's stale-while-revalidate cache: it answers with the expired number first, however old that is, and only then reads again.

## Watch out
- Home has no Accept or Decline any more, so the drop on answering happens on Roster only. The older Home screen with those buttons is used by fixtures and tests only.
- By the documentation (not tried on devices), an iPhone shows the app icon number only for a Home Screen app with notifications allowed, and Android Chrome has no such badge.
