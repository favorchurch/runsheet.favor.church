# Sections: Save and Cancel

rico-mode main decided these rules on 26 December 2026. They describe how sections follow [Save and Cancel](../542-save-cancel-build/) and the [sections design](../255-sections/).

## Cards

- **M1 — New section:** A new section is a draft in the editor, with Cancel and Save, like a new activity.
- **M2 — Convert to section and Section timing:** Each sheet has its own Cancel and Save. Save stores that change at once and offers Undo in the toast. Cancel stores nothing.
- **M3 — Convert to activity:** This opens the editor as a draft, with Cancel and Save.

## Table

- **M4 — One draft:** All of these changes join the one draft. The sheet's button reads Done and puts the change in the draft. Save is on the bar.
- **M5 — Version history:** Several section changes saved together in one Save are one version in Version history.
