#!/usr/bin/env node
/**
 * Asks the preview deployment, role by role, whether a pass for a test person opens `/mcp`, and how many tools it lists.
 *
 *   CRON_SECRET=… node scripts/mcp-role-proof.mjs https://preview.runsheet.favor.church campus-editor=123 no-role=456
 *
 * Each id is the Rock id of an active preview person whose last name starts with "ZZ Test". The preview deployment
 * needs `ROCK_ENVIRONMENT=preview` and assistant sign-in open. Set `VERCEL_AUTOMATION_BYPASS_SECRET` as well when the
 * preview asks for it. Only role names, statuses and counts are printed. Each pass is ended again after its call.
 */
const PREVIEW_HOST = 'preview.runsheet.favor.church';
const TIMEOUT_MS = 30_000;
const USAGE = `Usage: node scripts/mcp-role-proof.mjs https://${PREVIEW_HOST} <role>=<person id> [<role>=<person id> …]`;

/** Ends with a message of this script's own. Nothing that arrived from outside is ever part of it. */
function stop(message) {
  console.error(message);
  process.exit(2);
}

function previewOrigin(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    stop(USAGE);
  }
  // The secret goes to this one host, over https, and nowhere else.
  if (url.protocol !== 'https:' || url.host !== PREVIEW_HOST || url.username || url.password) {
    stop(`Refused: this runs only against https://${PREVIEW_HOST}.`);
  }
  return url.origin;
}

function rolesOf(pairs) {
  return pairs.map((pair) => {
    const found = /^([a-z][a-z-]{0,39})=([1-9]\d{0,9})$/.exec(pair);
    // What did not fit is not repeated: it may be something that should not be on a screen.
    if (!found) stop(USAGE);
    return { role: found[1], personId: Number(found[2]) };
  });
}

const [address, ...pairs] = process.argv.slice(2);
if (!address || pairs.length === 0) stop(USAGE);
const origin = previewOrigin(address);
const roles = rolesOf(pairs);
const secret = process.env.CRON_SECRET;
if (!secret) stop('Set CRON_SECRET to the preview deployment’s secret.');
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

const post = (path, headers, body) =>
  fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { ...(bypass ? { 'x-vercel-protection-bypass': bypass } : {}), ...headers },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

/** One role: what `/mcp` answered to its pass. `kind` is `answered`, `without access` or `failed`. */
async function prove(personId) {
  const asked = await post(
    '/api/mcp-auth/test-pass',
    { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    JSON.stringify({ personId }),
  );
  if (asked.status !== 200) return { kind: 'failed', says: `no pass (${asked.status})` };
  const pass = (await asked.json()).access_token;
  if (typeof pass !== 'string' || !pass) return { kind: 'failed', says: 'no pass in the answer' };

  try {
    const listed = await post(
      '/mcp',
      { authorization: `Bearer ${pass}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    );
    const answer = await listed.json().catch(() => null);
    if (listed.status === 403 && answer?.error === 'access_ended') return { kind: 'without access', says: 'pass, no access' };
    const tools = answer?.result?.tools;
    if (listed.status !== 200 || !Array.isArray(tools)) return { kind: 'failed', says: `pass, /mcp answered ${listed.status}` };
    return { kind: 'answered', says: `pass, ${tools.length} tools` };
  } finally {
    const ended = await post(
      '/api/mcp-auth/revoke',
      { 'content-type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({ token: pass }).toString(),
    ).catch(() => null);
    if (ended?.status !== 200) console.error('A pass could not be ended. It runs out by itself.');
  }
}

const counts = { answered: 0, 'without access': 0, failed: 0 };
for (const { role, personId } of roles) {
  // An error is named by its kind only: its message could hold what was sent.
  const { kind, says } = await prove(personId).catch((error) => ({ kind: 'failed', says: `no answer (${error?.name ?? 'Error'})` }));
  counts[kind] += 1;
  console.log(`${role}: ${says}`);
}
console.log(`${roles.length} roles: ${counts.answered} answered, ${counts['without access']} without access, ${counts.failed} failed`);
process.exitCode = counts.failed ? 1 : 0;
