---
title: Footer separator dot hides where the footer wraps
author: Rico
date: 2026-12-22
branch: office/cf60d756/T3
cost: { minutes: 1, tokens: 21820 }
id: l-bc1bb81b
scope: repo
status: active
src: agent
touches:
  - src/v3/workspace/KeyRolesStrip.tsx
  - src/v3/workspace/workspace.css
---

## Decided
Hide the Key roles footer's separator dot only while its two parts sit on different lines. KeyRolesStrip measures that with the dot shown and sets data-kr-wrapped on the footer; a CSS rule hides the dot then.

## Tried and ruled out
Gluing the dot to the text before it (nowrap, or inline layout) changes the dot's vertical alignment on a single line, so the 820 and 1440 px footer at 100% text no longer matches the old pixels.

## Watch out
In a narrow band of viewport widths the dot is hidden although both parts would fit on one line without it. CSS cannot show the dot unwrapped there.
jsdom has no layout, so the wrap test mocks getBoundingClientRect; the real check is a browser capture.

In the code: src/v3/workspace/KeyRolesStrip.tsx (fitSeparator, Foot); src/v3/workspace/workspace.css (.v3-kr-foot[data-kr-wrapped]).
