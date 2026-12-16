---
title: "The phone root turns header green only where a Runsheet screen is already painted over it, so Android's bottom bar matches without dark flashes"
author: Rico
date: 2026-12-16
branch: fix/bottom-navbar-green
cost: { minutes: 22, tokens: 166726 }
id: l-6e47b9ff
scope: repo
status: active
replaces: l-5d8804b5
src: agent
touches:
  - src/v3/styles/v3.css
  - src/lib/themeColor.test.ts
---

## Decided
On Android touch phones the page root takes the header green, because Chrome colours the bottom navigation bar from the root background and not from theme-color. The app-wide base stays light; the green applies only when a V3 screen is in the page, because that screen is what paints the light surface over it. Desktop, iOS and print keep the light root, because macOS and iOS rubber-band scrolling shows the root.
In the code: `:root:has(> body > .v3)` in src/v3/styles/v3.css, inside `@supports not (-webkit-touch-callout: none)` and `@media screen and (hover: none) and (pointer: coarse)`, using `--nav-bg`. The base in src/app/globals.css stays #f8fafc.

## Tried and ruled out
Green for the base html/body in the app globals: a cold-loaded not-found page flashed one full green frame, because Next streams an empty error document before the real page.
Moving the same rule into the V3 stylesheet without the :has() condition: it still flashed, because the stylesheet arrives before the V3 element exists.
Setting theme-color alone (PR 226): it colours only the top browser bar.

## Watch out
The classic editor at /create has no V3 root, so its bottom bar stays light.
A V3 screen wider than the phone would show green when panned sideways, so .v3 clips horizontal overflow. "Finish editing" still runs 8px past a 360px phone.
Playwright full-page captures drop touch emulation on tall pages, so use viewport captures to compare this.
