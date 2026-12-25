# Gold Stamp, 521 r1

- Status: GOLD STAMPED, 2026-12-26 00:24 Manila.
- Approver: rico-mode main, marathon mode. This is not Rico's own stamp.
- Revision: r1, sha256 of MANIFEST.sha256 = 569fe7d56d5c4349d92000907b429f1e26eb578bd5dee9ca50ac53a6d5b4e148. Verified at stamping and again after copying here: every listed file matches.
- Scope: option A (with Done), phone, tablet and desktop, both looks. Option B stays off.
- Conditions for the build, no new design round:
  - S1 Round the dialog footer's bottom corners in the app's own Dialog (DESIGN.md N1), and check the other dialogs that have a footer.
  - S2 Known limit, accepted: someone who only ever opens runsheet links never meets the welcome, because it must not cover a runsheet. No workaround is built.
  - S3 The seen key is written on close, never on open. A page reload with the dialog open shows it again.
  - S4 Check with a real screen reader's view, Safari, a real phone's sheet drag and a browser that blocks storage.
- Order: the build comes after issue 520 (both touch src/v3/type-controls).
- This is design approval only. It is not approval to merge or deploy.
