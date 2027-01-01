---
title: "A song's window takes no Back step of its own, because the song is already one"
author: Rico
date: 2027-01-01
branch: office/0689b931/T2
cost: { minutes: 19, tokens: 447241 }
id: l-9c53da28
scope: repo
status: active
src: agent
touches:
  - src/v3/ui/Dialog.tsx
  - src/v3/styles/v3.css
  - src/v3/shell/PageHeader.tsx
  - src/v3/shell/shell.css
  - src/v3/songs/SongPaneBar.tsx
  - src/v3/songs/edit/SongForm.tsx
  - src/v3/songs/SongReader.tsx
  - src/v3/songs/view.ts
  - src/v3/songs/useSongsAddress.ts
  - src/v3/songs/SongsTools.tsx
---

## Decided
From 900 px an open song, Edit and New song are one shared dialog over the list. The song is already a step of the address, so that dialog takes no history entry of its own. A song opened by its link gets the list put one step under it, so Back closes the window and the next Back leaves the page.
The dialog can also be shown as a plain part of the page. Under 900 the same element is the song's page, so a resize keeps what is typed and the focus.
Filters is a box under its button and not a dialog, because every filter is a step of the address too.

## Tried and ruled out
Ruled out from reading the code, not built:
Leaving the dialog its own history entry beside the song's: one press of Back then closes the dialog and leaves the song in the address.
Filters as a dialog: a filter picked in it adds a step above the dialog's entry. Back then skips that entry without telling the list, so the old filter stays on screen.
Two separate elements for the page and the window: crossing 900 px drops the form and everything typed in it.

## Watch out
When the list is put under a linked song, the history state must keep the app router's own marks. Without them Back loads the whole page again.
A dialog centred with translate becomes the box that fixed children are placed by, so a question opened inside it covers only the dialog. The song window is centred by its margins for that reason.
A video frame starts over when it is mounted again and also when it is only moved. The page and the window show the song's parts in two orders, so the video keeps one place and the other parts are drawn before or after it. Keys or a second wrapper at 900 px would stop a playing video when a phone is turned.
Safari gives a pressed button no focus. The focus goes to the nearest parent that can have it, here the page's main, before the click arrives. A box that closes when the focus leaves it must not count that as leaving.

In the code: src/v3/songs/useSongsAddress.ts (putListUnder), src/v3/ui/Dialog.tsx (page, headingId, size song), NoOverlayEntry in src/v3/songs/SongsScreen.tsx, src/v3/songs/SongsTools.tsx.
