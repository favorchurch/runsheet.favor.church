# Gold Stamp, issue 671, revisions R2 and R3

Two stamps, both Rico's. R2 on 2026-12-31 for the whole design. R3 on 2027-01-01 for the correction about the colour swatches (section "Gold Stamp on R3" below). The target for the build is R3: R2 plus that correction.

## Gold Stamp on R2

- Status: GOLD STAMPED, 2026-12-31 18:41 Manila.
- Approver: Rico, himself, on a question card. His exact pick: "Yes, Gold Stamp (Recommended)", on revision 2, content hash b07f1e7220f8, commit 6396a713.
- How it reached the designer: through rico-mode main's brief `state/briefs/table-select-stamped-1231.md` (rico-mode repository), which quotes the card. The designer did not see the card itself.
- Revision: R2. Content hash b07f1e7220f8 (recipe in PROVENANCE.md, recomputed at stamping: it matches). Commit 6396a713 on branch `design/671-table-select`. MANIFEST.sha256 checked at stamping: every listed file matches. The stamped files are those of commit 6396a713. Later commits change some of them for R3 (see "After the stamp").
- Scope, as the card put it: the stamp covers the table only. The phone's bottom bar keeps the real app's bar, which has the Runsheet tab on an open service. The prototype lacks that tab, so its bottom bar is not part of the target (see HANDOFF.md, "The Runsheet tab").
- Rico's answers on the same card:
  - P1, pasted rows below the last activity: "Leave out and say so (Recommended)". Paste does not create activities.
  - P3, the tools on a phone: "Only with words selected (Recommended)".
  - The build: "Take it (Recommended)", once the service tabs are live. They are: PR 679 merged 2026-12-31 18:43 Manila, main 30cde616.
- P2 (a song is a second line of the Activity cell in a spreadsheet) was not a question on the card. It is stamped as drawn in R2.
- Known limits, accepted with the stamp: N1 to N8 of DESIGN.md ("Not checked"). N9 is settled: the tabs are on main, and `src` and `public` of main 30cde616 are the same, file for file, as the base of R2 (feat/service-tabs-670 at ec0c0c82; `git diff --quiet ec0c0c82 30cde616 -- src public` exits 0).
- A change to the stamped target needs a new stamp from Rico for the part it touches.
- This is design approval. It is not approval to merge or deploy, and it is not acceptance of the built screens: that is Rico's too, later.

## After the stamp

- 2027-01-01: two wording changes about the key of a pasted and of a copied song, K1 and K2, are in HANDOFF.md section 13. They are rico-mode main's decisions, asked for by the build. Rico has not stamped them. Main lists them for him.
- 2027-01-01: revision R3, content hash e5130dbfc00f. The build found that the colour swatches can lie on the selected words, in a state no R2 picture shows. R3 corrects that (DESIGN.md, "What R3 changes", R3-1 to R3-3). It went to Rico through rico-mode main and he stamped it the same day: next section.

## Gold Stamp on R3

- Status: GOLD STAMPED, 2027-01-01. Rico's answer was read from the question card at 09:11 Manila.
- Approver: Rico, himself, on a question card. His exact pick: "Yes, Gold Stamp (Recommended)", on R3 of table select, content hash e5130dbfc00f.
- How it reached the designer: in a message from rico-mode main on 2027-01-01, which quotes the pick and names the revision and the hash. The designer did not see the card itself. No brief file was named.
- Revision: R3. Content hash e5130dbfc00f (recipe in PROVENANCE.md, recomputed at stamping: it matches). Commit abb28fe5 (abb28fe5ea7a84675b4f84893751a808d3243023) on branch `design/671-table-select`. MANIFEST.sha256 checked at stamping: every listed file matches. The stamped files are those of commit abb28fe5. Nothing in the design was changed to record this stamp: only STAMP.md and HANDOFF.md, which the manifest leaves out.
- Scope: the correction only, R3-1 to R3-3 of DESIGN.md ("What R3 changes") and section 14 of HANDOFF.md. Everything else is R2 as stamped, with the same scope (the table only) and the same answers P1 and P3.
- Passed on by main with the stamp: the link field stays as stamped, without highlight. While the link field is open the words that were selected are not highlighted, as in R2. R3 does not touch the link field.
- DESIGN.md and PROVENANCE.md of commit abb28fe5 still say that R3 awaits the stamp. They were written before it and belong to the stamped files, so they are left as they are. This file is the record.
- Known limits, accepted with the stamp: the same N1 to N8. At the end of the table, where it cannot move further, the swatches of the phone tools may lie on the words (R3-1). Where the side away from the words has no room in the window, the swatches of the small bar open on the other side (R3-2).
- K1 and K2 are not part of this stamp. They stay rico-mode main's decisions.
- This is design approval. It is not approval to merge or deploy, and it is not acceptance of the built screens.
