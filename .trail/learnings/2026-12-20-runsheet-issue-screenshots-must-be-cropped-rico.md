---
title: Runsheet issue screenshots must be cropped and redacted because the repo is public
author: Rico
date: 2026-12-20
branch: docs/learnings-leftovers-1220
cost: { minutes: 1, tokens: 1217 }
id: l-856d7c47
scope: repo
status: active
src: agent
---

## Decided
The Runsheet repo is public. Screenshots of prod show volunteer names, roster statuses and who edited what, so issues only get cropped or redacted images. Full shots stay in local .scratch.

## Tried and ruled out
- Attaching full prod screenshots to issues: rejected because it publishes personal data.
- ego-browser page.screenshot() and page.click() while the browser window is in the background: screenshots time out and clicks silently miss. A raw CDP Page.captureScreenshot and in-page element.click() through page.evaluate work.
- Captures at deviceScaleFactor 2 on emulated phone widths: some came out cropped to half the viewport. Divider lines that looked broken at DPR 1 were capture artifacts (clean at DPR 3), not a UI bug.

## Watch out
Redact names in Version history rows (editor and "to <person>" values), timeline people lines and Bulk edit People cells before posting.

In the code:
- Assets branch convention: <name>-screenshot-assets with files under .github/issue-assets/<name>/. Push it with git hash-object, mktree and commit-tree so the working tree is untouched.
- Redact with: magick in.png -fill '#d9ddd6' -draw 'rectangle x0,y0 x1,y1' -crop WxH+X+Y +repage out.png
