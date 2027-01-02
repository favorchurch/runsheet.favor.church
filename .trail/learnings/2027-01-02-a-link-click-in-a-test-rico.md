---
title: A Link click in a test moves the address only when the pages router sees it
author: Rico
date: 2027-01-02
branch: office/376d986d/T1
cost: { minutes: 38, tokens: 575968 }
id: l-a893b4e5
scope: repo
status: active
src: agent
touches:
  - src/v3/shell/destinations.ts
  - src/v3/shell/AccountDialog.tsx
  - src/v3/shell/AppShell.tsx
  - src/v3/shell/shell.css
  - DESIGN.md
  - src/v3/shell/fixtures/SongsMenu.tsx
  - src/v3/shell/fixtures/index.ts
  - ".scratch/376d986d/measure/measure.mjs"
  - ".scratch/376d986d/measure/measure2.mjs"
  - src/v3/shell/__tests__/destinations.test.ts
---

## Decided
Tests that click a Songs link in the Account window watch the navigation through the pages router context (RouterContext), with a push mock that moves the address a little late, as the app router commits it.
In the code: src/v3/shell/__tests__/songsAccount.test.tsx (navigate, pagesRouter).

## Tried and ruled out
Providing only AppRouterContext: next/link in Jest is the pages link, which calls no router when RouterContext is missing, so a click navigates nowhere and nothing fails.
Mocking next/dist/client/components/app-router-instance: the app-dir link is not the one Jest loads, so the mock saw no clicks.

## Watch out
A synchronous push mock hides a close that races the move: the overlay's back step only runs while the address has not moved yet. Move the address late in the test, or a mutation that drops leavingWithOverlay still passes.
