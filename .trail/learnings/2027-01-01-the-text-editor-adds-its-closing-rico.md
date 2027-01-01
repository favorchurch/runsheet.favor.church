---
title: "The text editor adds its closing empty line before any focus, because Safari crashed on a text that ends with a list"
author: Rico
date: 2027-01-01
branch: fix/742-safari-list-cell
cost: { minutes: 24, tokens: 197234 }
id: l-891d203f
scope: repo
status: active
src: agent
touches:
  - src/v3/editor/RichTextEditor.tsx
  - src/v3/editor/__tests__/RichTextEditor.test.tsx
  - tests/safari-list-742/playwright.config.ts
  - tests/safari-list-742/list.pw.ts
  - src/v3/fixtures/gallery/guard.ts
---

## Decided
The rich text editor adds its closing empty paragraph itself, as soon as it exists and before anything focuses it. That is neither an edit nor an Undo step.

Why: Tiptap adds an empty paragraph after a closing list with the editor's first transaction. In Safari and on iOS its focus command focuses the editor from inside its own transaction, and that focus sends another one. The paragraph goes in there, so the outer transaction no longer fits the text and throws "Applying a mismatched transaction". In the Table the whole page was replaced by "Something went wrong". Chromium focuses later, so it never showed.

In the code: the first effect in `src/v3/editor/RichTextEditor.tsx`; `tests/safari-list-742/` for WebKit; issue 742. The fault was in every version since V3 reached main (PR 190, 15 Dec 2026).

## Tried and ruled out
Turning the trailing paragraph off for every editor: it changes what people can do after a list, in every browser.

## Watch out
Only a text that ENDS with a list is hit, so a fixture with plain text proves nothing.
jsdom takes the same path when `navigator.platform` is mocked as "iPhone", so a unit test catches this without a browser.
The fixture gallery is off in a production build. To check one, take the NODE_ENV line out of its guard in a scratch copy, never in the change.
