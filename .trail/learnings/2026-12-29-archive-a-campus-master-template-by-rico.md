---
title: "Archive a campus master template by swapping names, and give the new one the exact name first"
author: Rico
date: 2026-12-29
branch: chore/sunday-template-1229
cost: { minutes: 30, tokens: 301568 }
id: l-7aabdc10
scope: repo
status: active
src: agent
touches:
  - package.json
  - public/favicon.png
  - public/v3/logo/app-icon.svg
  - public/v3/logo/favicon.svg
  - public/v3/logo/runsheet-icon-on-dark.svg
  - public/v3/logo/runsheet-icon.svg
  - public/v3/logo/runsheet-lockup.svg
  - src/app/apple-icon.png
  - src/app/icon.svg
  - src/v3/offline/__tests__/serviceWorker.test.ts
---

## Decided
A campus's old master template is archived by renaming, with no code change. The replacement takes the exact master name first, then the old one gets a name with no campus in it but the same ending. The Templates list then skips the old one, the ending keeps it out of the services lists, and renaming it back restores it.

New templates call their songs Song 1, Song 2 and so on, never real song titles.

## Tried and ruled out
- Renaming the old master first: while the exact name is missing, opening or creating from the campus master makes a new hardcoded one.
- Clearing the Rock cache after the change: not needed. The first opens showed the old copy, then the app refreshed itself.

## Watch out
- The default mark only steers the New service sheet. Special events and the bulk Grow button start from whichever template holds the exact master name, so a Grow template is not used by that button.
- A new runsheet starts one hour before the service whatever the template's preparation time is. Teams set Start by hand.
- A blank activity title cannot be written back through the attribute value endpoint, so undoing a filled-in blank means deleting the stored value.

In the code: the exact name is "<CAMPUS> // Runsheet Master Template", looked up by rockEnsureRunsheetTemplate (lowest id wins) and used by createServiceRunsheetInternal and rockSyncGrowRunsheets. toTemplateRecord returns null for a name with no single campus. The start rule is parseStartTimeFromRunsheetName. Done for Manila on 2026-12-29: channel 259 took the name, channel 84 became "Archived Sunday master 84 // Runsheet Master Template".
