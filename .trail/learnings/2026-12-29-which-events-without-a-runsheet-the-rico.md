---
title: "Which events without a runsheet the Services list shows, and for how far ahead"
author: Rico
date: 2026-12-29
branch: fix/625-global-without-runsheet
cost: { minutes: 53, tokens: 744472 }
id: l-6478c2df
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/app/(v3)/services/__tests__/arrival.test.tsx
  - src/app/(v3)/services/page.tsx
  - src/lib/v3/home/nextServiceDay.ts
  - src/lib/v3/services/awaitingRule.test.ts
  - src/lib/v3/services/awaitingRule.ts
  - src/lib/v3/services/serviceList.ts
  - src/server-actions/v3/global/listGlobalEvents.ts
  - src/server-actions/v3/global/rockGlobalSchedules.ts
  - src/server-actions/v3/internal/awaitingEvents.test.ts
---

## Decided
The Services list shows an upcoming event that has no runsheet only when it is a Global event, a Sunday service, a special one-off event, the Manila Saturday or Brisbane Friday youth service, or (for the Grow team only) Grow. Weekly services are listed 8 weeks ahead, special and Global events always. The switch starts on shown. Home shows only the Global ones.

## Tried and ruled out
Using the RSVP check-in switch to tell a service from a set-up or team entry: it is a setting per event, is off for Sundays and on for Kids, so it does not separate them.

## Watch out
A colour token added at the end of the token file can land inside the reduced-motion block and then exists only for people with reduced motion. Tests that read the file passed; only pictures showed it. In the code: the rule is src/lib/v3/services/awaitingRule.ts, the tokens go in the first :root block of src/v3/styles/tokens.css.
