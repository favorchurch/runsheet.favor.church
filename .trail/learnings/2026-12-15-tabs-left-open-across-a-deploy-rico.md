---
title: "Tabs left open across a deploy get Skew Protection plus a reload prompt, and the toast container stays on every page"
author: Rico
date: 2026-12-15
branch: docs/trail-learning-smoke-phase2
cost: { minutes: 87, tokens: 878503 }
id: l-25550dea
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/server-actions/internal/rockResolveAccess.test.ts
  - src/server-actions/internal/rockResolveAccess.ts
---

## Decided
Tabs left open across a deploy are handled in two layers. Vercel Skew Protection (turned on 16 Dec 2026 with Rico's go, 12 hours) keeps a recent tab talking to the build it loaded. An in-app reload prompt covers older tabs. The prompt never reloads by itself, because someone may have unsaved text open.
The query client loads only with the classic editor, and the Auth0 browser provider is gone: nothing used it, yet it made a session request on every full page load.
The toast container stays on every page, because the event forms that V3 opens in its dialogs show their success and error messages through it.

## Tried and ruled out
Moving the toast container to the classic editor together with the query client, as the smoke audit proposed: the event dialogs in V3 would have lost their messages with no error.
Judging this change by the size table in the Next build output: it leaves out root layout code, so it showed no difference. Measure the scripts a live page loads instead.

## Watch out
Skew Protection is a project setting, not code, and applies only to builds made after it was turned on.
A new fixture group must also be added to the fixture registry test, and V3 styles may only use the shared breakpoints. Targeted tests miss both; the full run catches them.
Open PRs that each bump the version conflict on that one line after every merge, and the rebase changes the head, so the approval has to be given again.

In the code: src/app/layout.tsx, src/app/create/layout.tsx, src/components/providers/AppToaster.tsx, src/v3/recovery/, src/v3/services/__tests__/fixtureRegistry.test.ts, src/v3/ui/__tests__/tokens.test.ts. Setting: skewProtectionMaxAge=43200 on the Vercel project runsheet.favor.church (0 turns it off). PRs 218 and 221.
