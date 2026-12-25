---
title: "Phone Compare is the desktop table, and the gallery cannot show the doubled service"
author: Rico
date: 2026-12-22
branch: docs/learnings-leftovers-1220
cost: { minutes: 153, tokens: 831517 }
id: l-60c458df
scope: repo
status: active
src: agent
touches:
  - "src/v3/actions/useCompareSet.ts"
  - "src/v3/actions/CompareTable.tsx"
  - "src/v3/actions/actions.css"
---

## Decided
- On phones, Compare is the desktop table, not stacked services. Each field label is a thin row above the values so the services share the full width. A narrow label column left less room for notes and broke "People" mid-word at the largest text size.
- A service is added to Compare in one place, which checks the latest state, so it cannot appear twice.

## Tried and ruled out
- Reproducing the doubled service in the made-up gallery. It never doubles there, even on the old code. On production 2.7.4 it doubled on every open and reload of an address naming one other service. It was the same service added twice, not two runsheets in Rock.

## Watch out
- A clean gallery run does not prove a Compare address works. Check a real service address, signed in, after deploy.
- Jest tests that fire popstate from a script miss Back bugs that a real browser shows (issue 423).
- The gallery is off in production builds, so compare versions with two dev servers.

In the code: `joined()` in `src/v3/actions/useCompareSet.ts`; phone rules in `src/v3/actions/actions.css`; gallery `/dev/v3/D11-ws?with=b,c,d` with `V3_FIXTURE_GALLERY=1`. PR 417, issues 303, 421, 423.
