---
title: "A test of a link that closes its window must move the address late, or it misses a race"
author: Rico
date: 2027-01-02
branch: fix/draft-early-typing-769
id: l-edf3796b
scope: repo
status: active
src: agent
touches:
  - src/v3/shell/__tests__/songsAccount.test.tsx
---

## Decided
Tests that click a Songs link in the Account window watch the navigation through the pages router context (RouterContext), with a push mock that moves the address a little late, as the app router commits it.
In the code: src/v3/shell/__tests__/songsAccount.test.tsx (navigate, pagesRouter).

## Tried and ruled out
Providing only AppRouterContext: next/link in Jest is the pages link, which calls no router when RouterContext is missing, so a click navigates nowhere and nothing fails.
Mocking next/dist/client/components/app-router-instance: the app-dir link is not the one Jest loads, so the mock saw no clicks.

## Watch out
A synchronous push mock hides a close that races the move: the overlay's back step only runs while the address has not moved yet. Move the address late in the test, or a mutation that drops leavingWithOverlay still passes.
