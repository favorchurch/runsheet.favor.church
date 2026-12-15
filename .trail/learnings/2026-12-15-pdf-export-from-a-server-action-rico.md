---
title: PDF export from a server action needs the fonts traced into each page that bundles it
author: Rico
date: 2026-12-15
branch: fix/v3-export-pdf-fonts
id: l-b8150bd2
scope: repo
status: active
src: agent
touches:
  - tests/unit/config/pdfExportTracing.test.ts
  - next.config.js
  - src/v3/actions/server/exportServicePdf.ts
---

## Decided
A server action that renders a PDF needs pdfkit's fonts traced into the function of every page that bundles it, not only the PDF API route. V3's exportServicePdf runs inside the /services/[channelId] and /runsheet page functions, so both now carry the PDF trace includes.

## Watch out
- Without the fonts, an export throws MODULE_NOT_FOUND for Helvetica.cjs as an unhandled rejection. Vercel then exits the Node process (status 128), every request on that instance fails, and the browser shows "Application error: a client-side exception". A try/catch around renderToBuffer does not catch it.
- Next matches outputFileTracingIncludes keys with picomatch contains:true, so they are unanchored. '/runsheet' also matches /api/runsheet-notes*, and no glob can avoid that.
- A new page that mounts the V3 service actions (connected.ts) needs a key. tests/unit/config/pdfExportTracing.test.ts fails until it has one.

In the code: next.config.js outputFileTracingIncludes, src/v3/actions/server/exportServicePdf.ts, tests/unit/config/pdfExportTracing.test.ts. To check after a build, look for standard-fonts in .next/server/app/**/page.js.nft.json.
