---
title: "Runsheet's assistant tools call only the actions the pages call, and say when Rock could not be read"
author: Rico
date: 2026-12-31
branch: feat/570-reading-guides
cost: { minutes: 37, tokens: 1297932 }
id: l-cd4ea8b6
scope: repo
status: active
src: agent
touches:
  - README.md
  - scripts/mcp-role-proof.mjs
  - src/mcp/appMcp.ts
  - src/mcp/guides.test.ts
  - src/mcp/guides.ts
  - src/mcp/roleProofScript.test.ts
  - src/mcp/proof.test.ts
  - src/mcp/testPeople.ts
  - src/mcp/testRock.ts
  - src/mcp/tools.proof.test.ts
---

## Decided
Runsheet's own assistant tools call only the server actions the pages call, and never the code behind those. The actions check the person themselves, so a tool needs no permission rule of its own. The tools stay apart from the ones Rock MCP relays, which keep answering exactly as before.

When part of an answer could not be read from Rock, the tool says so. It is never told as "none" or "no access".

In the code: tools in src/mcp/tools, the fence in src/mcp/imports.test.ts (each imported server module must start with 'use server'), the Rock MCP answers pinned in src/mcp/relay.contract.test.ts.

## Tried and ruled out
Naming the person of a finished sign-in from the sign-in's claims alone, as Connect does. Runsheet also knows people by verified email, so the person is worked out the way the website does it.

Fencing the tools by folder name. Some folders hold both page actions and unchecked code, so the test looks at 'use server' instead.

## Watch out
On production, POST /mcp without a sign-in answers 401 and not 404, because the Rock MCP side is switched on there. To see that the app's own sign-in is shut, ask for its discovery addresses: those answer 404.

Tests that connect more than ten made-up assistants need an address each (x-vercel-forwarded-for), or registration answers 429.

The tools' own tests had not been run yet when this was written.
