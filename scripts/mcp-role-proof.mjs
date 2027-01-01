#!/usr/bin/env node
/**
 * Asks the preview deployment, role by role, whether a pass for a test person opens `/mcp`, how many tools it lists, and
 * how much each reading tool gives. A person with no service is asked about one that is not there, which each tool must
 * refuse. Someone who may not start new services is refused the templates. Finding people and the guides are not asked
 * here: check those by hand. Compare the counts with what the same person sees when signed in to the preview. Songs stop
 * at 50.
 *
 *   CRON_SECRET=… node scripts/mcp-role-proof.mjs https://preview.runsheet.favor.church campus-editor=123 no-role=456
 *
 * Each id is the Rock id of an active preview person whose last name starts with "ZZ Test". The preview deployment
 * needs `ROCK_ENVIRONMENT=preview` and assistant sign-in open. Set `VERCEL_AUTOMATION_BYPASS_SECRET` as well when the
 * preview asks for it. Only role names, statuses and counts are printed. Each pass is ended again after its call.
 */
const PREVIEW_HOST = 'preview.runsheet.favor.church';
const TIMEOUT_MS = 30_000;
/** What `src/mcp/tools/step1/planningOptions.ts` answers about templates to someone who may not start new services. */
const NO_TEMPLATES = 'Only people who may start new services can see the templates.';
/**
 * What each reading tool is asked, and the list in its answer that is counted. `service`: the first service listed.
 * `someRoles`: not every role is offered it. Any other that is not offered is a failure. `refusal`: the one refusal that
 * is a right answer.
 */
const QUESTIONS = [
  { tool: 'runsheet_me', count: 'tools' },
  { tool: 'runsheet_services', args: { limit: 100 }, count: 'services' },
  { tool: 'runsheet_order', service: true, count: 'segments' },
  { tool: 'runsheet_service_details', service: true, args: { limit: 100 }, count: 'activities' },
  { tool: 'runsheet_changes', service: true, count: 'changes' },
  { tool: 'runsheet_compare', service: true, count: 'services' },
  { tool: 'runsheet_songs', count: 'songs' },
  { tool: 'runsheet_planning_options', someRoles: true, args: { about: 'templates' }, count: 'templates', refusal: NO_TEMPLATES },
  { tool: 'runsheet_my_roster', count: 'assignments' },
  { tool: 'runsheet_team_roster', args: { limit: 100 }, count: 'teams' },
];
/** An id no service has: the highest one Rock could give. */
const NO_SERVICE = 2_147_483_647;
/** What `src/mcp/appMcp.ts` answers about it. Any other error says nothing about access, such as a read that failed. */
const NOT_FOUND = 'That service was not found, or you cannot see it.';
/** Whether a tool refused in exactly these words. */
const refusedWith = (said, given, words) => said === 200 && given?.result?.isError === true && given.result.content?.[0]?.text === words;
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

  const ask = async (method, params) => {
    const answered = await post(
      '/mcp',
      { authorization: `Bearer ${pass}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    );
    return { status: answered.status, answer: await answered.json().catch(() => null) };
  };
  try {
    const { status, answer } = await ask('tools/list');
    if (status === 403 && answer?.error === 'access_ended') return { kind: 'without access', says: 'pass, no access' };
    const tools = answer?.result?.tools;
    if (status !== 200 || !Array.isArray(tools)) return { kind: 'failed', says: `pass, /mcp answered ${status}` };

    const names = new Set(tools.map(({ name }) => name));
    const found = [];
    let failed = false;
    let serviceId;
    for (const { tool, args, service, someRoles, count, refusal } of QUESTIONS) {
      const short = tool.replace('runsheet_', '');
      if (!names.has(tool)) {
        if (!someRoles) failed = true;
        found.push(`${short} ${someRoles ? 'not offered' : 'MISSING'}`);
        continue;
      }
      const { status: said, answer: given } = await ask('tools/call', { name: tool, arguments: { ...args, ...(service ? { serviceId: serviceId ?? NO_SERVICE } : {}) } });
      if (service && !serviceId) {
        // This person has no service, so there is none to count. The tool must then refuse one that is not there.
        const refused = refusedWith(said, given, NOT_FOUND);
        if (!refused) failed = true;
        found.push(`${short} ${refused ? 'refused' : 'FAILED'}`);
        continue;
      }
      if (refusal && refusedWith(said, given, refusal)) {
        found.push(`${short} refused`);
        continue;
      }
      const list = said !== 200 || given?.result?.isError ? null : given?.result?.structuredContent?.[count];
      if (!Array.isArray(list)) failed = true;
      else if (tool === 'runsheet_services') serviceId = list[0]?.serviceId;
      found.push(`${short} ${Array.isArray(list) ? list.length : 'FAILED'}`);
    }
    return { kind: failed ? 'failed' : 'answered', says: [`pass, ${tools.length} tools`, ...found].join(', ') };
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
