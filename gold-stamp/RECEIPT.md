# Receipt · Runsheet Songs (issue 669)

Status: GOLD STAMPED on R3 (R2 stamped first, then the correction of the Runsheet tab on an open service). IMPLEMENTATION READY.

- Intent: Rico, typed, 2026-12-31: "Runsheet songs, I want a song manager as well for runsheet. We had one in v1. /design-grilling then we gold stamp via fable after." Mission: issue 669 and ~/Git/rico-mode/state/briefs/runsheet-song-manager-stamp-1231.md.
- Added during the design, relayed in the session on 2026-12-31: YouTube embeds for songs that have a link, kept below. The top bars dark green on desktop too, Songs drawn to match. "Wait for my stamp", no build before it.
- Rico on R1, typed, 2026-12-31 17:41, no stamp: "Sung x times - make it expandable first, collapsed by default, loading in bg then load only when expanded". Brief: ~/Git/rico-mode/state/briefs/song-manager-r2-1231.md.
- Revision: R2. Designer: Fable 5.2. Change against R1: the Sung history is one closed line, its number arrives in the background, its list of services is read on opening. Also the unsaved-changes guard of the mock now arms in the same tick as the first change. Nothing else.
- R1, superseded, not stamped: hash 1abe37ab306c8604c98590e05a9424d03c40cbf812d908e2c075029df75ed21e. Its pictures are kept in .scratch/song-manager-1231/r1-evidence.
- Artifact: .scratch/song-manager-1231/wt/gold-stamp (DESIGN.md, PROVENANCE.md, mock.patch, studio, tools, evidence).
- Content hash: sha256 of MANIFEST.sha256 = ff671a874e1a58e1c792e1cd373d091dcae68efa6b4f4d879bdd8b93ab2eb3e8 (161 files listed).
- Base: origin/main 3180844c. Worktree branch design/669-song-manager, nothing committed.
- Open it: https://osmanthus.taileb0cbd.ts.net:8669/review (tailnet only), or http://127.0.0.1:8669/review.
- Evidence: 141 captures (47 scenes and steps at 390x844, 820x1180, 1440x900). 59 browser checks in Chromium, 0 failed. The same 59 in WebKit, 0 failed. Against R1, pixel by pixel: 72 of 135 pictures identical, on song pages the change starts at the Sung line, nothing above it moved. Sideways scroll checked on every scene at 360, 390, 820 and 1440.
- Not verified: a physical phone, a screen reader, the real YouTube player, the library at its real size of 479 songs.

## Gold Stamp
- Approver: Rico.
- When: 2026-12-31, question card answered by 18:15 Manila. Source: ~/Git/rico-mode/state/briefs/song-manager-stamped-1231.md, relayed by rico-mode main.
- Revision and hash: R2, sha256 of MANIFEST.sha256 = ff671a874e1a58e1c792e1cd373d091dcae68efa6b4f4d879bdd8b93ab2eb3e8. Checked again when this was written: the file on disk has that hash.
- His picks, word for word:
  - The stamp on revision 2: "Yes, Gold Stamp (Recommended)". The card named: the Sung line closed with background loading, archive at once with Undo and no confirm step (G2), only editors and admins see archived songs (G6), the video last under the lyrics (G4).
  - The date "last 6 Dec 2026" on the closed Sung line (G7): "Keep the date (Recommended)".
  - The build: "Take it now (Recommended)".
- Scope: the whole of R2 as in DESIGN.md, A1 to A9 and its states.
- Not named on the card and stamped as drawn: G1 (a song opens beside the list from 1180), G3 (Missing picks one gap), G5 (only the song's top bar is dark green on desktop).
- Known limits at the stamp: no physical phone, no screen reader, a drawn YouTube player, 38 made-up songs instead of 479.
- This is a design approval. Push, merge, deploy and writes to production Rock are separate permissions.

## Correction after the stamp: R3
- Rico, typed, 2026-12-31 18:17, with a phone screenshot of the open Sunday Service in the prototype: "Wait I'm on a live runsheet yet there's no runsheet tab". Source: the "Added 18:17" part of ~/Git/rico-mode/state/briefs/song-manager-stamped-1231.md.
- Cause: the prototype's open service did not name its service to the shell. The app's shell was right and is untouched.
- Corrected: an open service shows five tabs on phone and tablet with Runsheet last and marked, the soft orange live tab while it runs, and Runsheet marked in the desktop rail. Also when the service is opened from a song. Songs with no live service keeps four tabs. No Songs screen changed.
- R3 hash: sha256 of MANIFEST.sha256 = 6f2b9469c0fa6f905520f8cda4cf4fdafe6c17a37755842a761314f930b6cc7c (164 files). R2, stamped, is commit b156037979bba8b0f0f608d124f5f8dfc4ac9251 on branch design/669-song-manager, unchanged.
- Evidence: 144 captures (48 scenes and steps at 390, 820, 1440). 69 checks in Chromium and the same 69 in WebKit, 0 failed. Ten of them are new: five tabs at 360 and 390 with no cut label, every tab at least 44 px, the roster number and the live dot inside the screen.
- Pictures for Rico's yes: evidence/phone-around--service.png, evidence/phone-around--service-live.png, evidence/desktop-around--service.png.
- Rico's yes on R3: given. 2026-12-31, question card, recorded 19:05 Manila: "Yes, stamp this version (Recommended)" for revision 3, manifest 6f2b9469c0fa6f905520f8cda4cf4fdafe6c17a37755842a761314f930b6cc7c. Source: the "19:05" part of ~/Git/rico-mode/state/briefs/song-manager-stamped-1231.md, relayed by rico-mode main. Checked when this was written: the file on disk has that hash. R3 is commit 336429b2a8184f8f9e9fa8b48bf726431641195b.
- The stamp now stands on R3. The build runs on a separate pane and builds from R3.

## After the stamp
- Handoff: HANDOFF.md beside this file, also posted on issue 669.
- Next gates: independent check of the build against this design, then Rico's final acceptance of the built screens.
