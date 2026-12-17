---
title: "Simultaneous special-event creates rely on Rock refusing a duplicate Guid, with a per-submission fill token"
author: Rico
date: 2026-12-17
branch: office/147bb274/compose-T3-T5-T6
cost: { minutes: 1, tokens: 1521 }
id: l-938a4d31
scope: repo
status: active
src: agent
---

## Decided
- Each special-event session gets a deterministic ContentChannel Guid from campus, date, normalized title and time. Rock refuses a duplicate Guid (generic 500), so two simultaneous creates of one session leave one row. After any failed POST the app reads by Guid and adopts an existing row as the winner.
- ForeignGuid holds the event id that groups sessions created together (#191). It is shared: a submission that adds sessions to an existing event adopts that event's id. Never use it to prove who created a row.
- ForeignId is the "being filled" marker. It holds a random nonzero token per submission, set in the create POST itself. After an ambiguous POST, a row carrying this submission's own token is filled and cleared; any other token is left alone, and copy-from-first waits about 20 s then refuses with a retry message. Rico chose this (2026-12-17, requirements r4).

## Tried and ruled out
- Description for the marker: it renders as the runsheet subtitle.
- Ownership by ForeignGuid: two concurrent submissions can share an event id, so a loser could fill the winner's row.
- Taking over a marker after a timestamp expiry: no atomic fencing in Rock, so a slow but live writer and the taker could both fill.
- A new lock table: a shared-database change, not needed once Rock's Guid uniqueness did the work.

## Watch out
- A writer that crashes mid-fill leaves a stuck marker; fix by hand in Rock.
- Two partly overlapping submissions at the same instant can get two event ids (two cards); each session still has one runsheet.
- Proven on rock-preview with ZZ Test records only.

In the code: special-event create path in src/server-actions (Guid, ForeignGuid, ForeignId handling), PATCH /ContentChannels/{id} {ForeignId: null} to clear.
