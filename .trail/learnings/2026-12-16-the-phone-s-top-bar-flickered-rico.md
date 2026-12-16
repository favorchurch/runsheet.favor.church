---
title: "The phone's top bar flickered on tab switches because Next drops the theme-color tag with each page, so the root layout carries its own copy"
author: Rico
date: 2026-12-16
branch: office/4cc261a7/T1
id: l-67c67dcc
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/app/layout.tsx
  - src/lib/themeColor.test.ts
---

## Decided
The theme-color tag is written twice with the same colour: once in the root layout and once through Next's viewport export. Next renders the viewport export with each page, so a tab switch to a page that is not prefetched removes the tag until the server answers, and the phone's top bar turns light for that time. The root layout stays mounted, so its tag does not go away.
In the code: src/app/layout.tsx; the test is src/lib/themeColor.test.ts.

## Tried and ruled out
- Only the layout tag: a cold-loaded not-found page such as /foo lost the green top bar for about 1.6 s, because Next first streams an error document that does not include the root layout.
- Blaming the page root background rule or the 2.2.0 motion work: in a per-frame record the root and body stayed green in every frame, and the V3 element never left the body.

## Watch out
- Do not remove one of the two tags as a duplicate.
- It shows when the next page has to wait for the server: Runsheet to Home (575 ms without the tag) and rapid tapping (867 ms) on a slow network. Unhurried switches between the other tabs did not show it.
