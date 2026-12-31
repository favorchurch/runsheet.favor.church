/**
 * One Sunday runsheet and its default template on the in-memory Rock and store. Made-up data only.
 * Ids: the runsheet's activities are 201 to 206, its hidden roster row 290, the template's rows 301 to 304.
 */
import { jest } from '@jest/globals';
import { editorSession, fakeRock, ATTRIBUTES } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { previewPutBack, readReset, startPutBack, startReset, stepReset } from '@/server-actions/v3/reset';
import type { StepResetResult } from '@/lib/v3/reset/types';
import { configureMemoryStore } from '../../apply-to-day-history/memoryStore';

export const SHEET = 60;
export const TEMPLATE = 61;
const CHANNEL_KEYS = { RunsheetTemplateType: 'sunday', RunsheetTemplateDefault: 'True', RunsheetTemplateName: 'Sunday Service' };

export const originals = { get: fakeRock.get, post: fakeRock.post, patch: fakeRock.patch, del: fakeRock.del };

export interface Presence {
  person_id: number;
  display_name: string;
  editing_item_id: number | null;
  mode?: 'viewing' | 'editing';
}

export function editor(personId = 505, fullName = 'Ada Editor') {
  return { ...editorSession('MNL'), personId, personIds: [personId], contact: { id: personId, fullName } };
}

/** The store with what a reset asks of it: entries of some kinds, people present, and faults on a read back. */
export function configureStore() {
  const store = configureMemoryStore();
  const base = global.fetch;
  const state = { presence: [] as Presence[], presenceDown: false, snapshot: undefined as undefined | ((snapshot: any) => unknown) };
  const respond = (payload: unknown, status = 200) => ({ ok: status < 300, status, text: async () => JSON.stringify(payload) }) as Response;
  global.fetch = (async (raw: unknown, init?: any) => {
    const url = new URL(String(raw));
    if (url.pathname.endsWith('presence')) {
      if (state.presenceDown) return respond({}, 503);
      const at = new Date().toISOString();
      const until = new Date(Date.now() + 60_000).toISOString();
      return respond(state.presence.map((p) => ({ channel_id: SHEET, mode: 'editing', last_heartbeat_at: at, expires_at: until, ...p })));
    }
    const kinds = /^in\.\((.*)\)$/.exec(url.searchParams.get('field_key') ?? '')?.[1].split(',');
    if (url.pathname.endsWith('change_log') && kinds) {
      const channel = Number(url.searchParams.get('channel_id')!.slice(3));
      return respond(
        store.log
          .filter((row) => row.channel_id === channel && kinds.includes(row.field_key))
          .sort((a, b) => b.revision - a.revision || b.entry_index - a.entry_index)
          .slice(0, Number(url.searchParams.get('limit'))),
      );
    }
    const answer = await base(raw as any, init);
    if (!url.pathname.endsWith('version_snapshots') || !state.snapshot) return answer;
    const rows = JSON.parse(await answer.text());
    return respond(rows.map((row: any) => ({ ...row, snapshot: state.snapshot!(row.snapshot) })));
  }) as typeof fetch;
  return Object.assign(store, state, { state });
}

export function seed({ template = true }: { template?: boolean } = {}) {
  Object.assign(fakeRock, originals);
  fakeRock.reset();
  if (!ATTRIBUTES.some((a) => a.Key === 'SECTION')) ATTRIBUTES.push({ Id: 7700, Key: 'SECTION', Name: 'Section', FieldTypeId: 1 });
  fakeRock.addChannel(SHEET, 'MNL Service // January 10, 2027 // 10AM');
  Object.assign(fakeRock.channels.get(SHEET)!, { ItemsManuallyOrdered: false, ForeignKey: '9:30:00 AM' });
  const add = (id: number, order: number, title: string, values: Record<string, string>) =>
    fakeRock.addItem(SHEET, id, order, { ACTIVITYTITLE: `<p>${title}</p>`, ...values }, title);
  add(201, 1, 'Doors', { DURATION: '10', AUDIO: '<p>House music</p>', SIBLINGKEY: 'sib-1' });
  add(202, 2, 'Fast Songs', { DURATION: '0', SECTION: 'end:40' });
  add(203, 3, 'Song one', { DURATION: '3.283333333333333', SONGITEMID: '0', DESCRIPTION: '<p>Key G</p>' });
  // Two rows on one order: the lower id shows first.
  add(204, 3, 'Song two', { DURATION: '4', SONGITEMID: '88' });
  add(205, 7, 'Message', { DURATION: '35' });
  fakeRock.setValue(205, 'PLATFORM', '3f2504e0-4f89-11d3-9a0c-0305e82c3301', 'Sam Speaker');
  add(206, 9, 'Close', { DURATION: '5' });
  fakeRock.addItem(SHEET, 290, 8, { PLATFORM: 'Dee Rector' }, 'Roster: Service Director');
  if (template) {
    fakeRock.addChannel(TEMPLATE, 'MNL // Sunday Service // Runsheet Master Template');
    const row = (id: number, order: number, title: string, values: Record<string, string>) =>
      fakeRock.addItem(TEMPLATE, id, order, { ACTIVITYTITLE: title && `<p>${title}</p>`, SIBLINGKEY: `t-${id}`, ...values }, title || 'New Segment');
    row(301, 1, 'Welcome', { DURATION: '5', AUDIO: '<p>Mics</p>' });
    row(302, 2, 'Worship', { DURATION: '0', SECTION: 'len:20' });
    row(303, 3, '', { DURATION: '5', SONGITEMID: '0' });
    row(304, 4, 'Sermon', { DURATION: '40' });
    fakeRock.addItem(TEMPLATE, 390, 5, { PLATFORM: 'Nobody' }, 'Roster: Service Director');
  }
  fakeRock.nextId = 5000;
  fakeRock.get = async (url, params) => {
    if (url !== '/ContentChannels') return originals.get(url, params);
    return [...fakeRock.channels.values()]
      .filter((channel) => channel.Name.endsWith('Runsheet Master Template'))
      .map((channel) => ({ ...channel, AttributeValues: Object.fromEntries(Object.entries(CHANNEL_KEYS).map(([key, Value]) => [key, { Value }])) }));
  };
  fakeRock.writes = [];
}

export const rowsNow = () => fakeRock.channelItems(SHEET).filter((item) => !item.Title.startsWith('Roster:'));
export const titlesNow = () => rowsNow().map((item) => item.Title);
export const TEMPLATE_TITLES = ['Welcome', 'Worship', 'New Segment', 'Sermon'];

/** All a runsheet holds, in order, without the ids. */
export function contentNow() {
  return rowsNow().map((item) => ({
    title: item.Title,
    values: Object.fromEntries(ATTRIBUTES.flatMap(({ Key }) => (fakeRock.value(item.Id, Key) ? [[Key, fakeRock.value(item.Id, Key)]] : []))),
  }));
}

let keys = 0;
export const newKey = () => `request-${++keys}`;

export async function seenNow(): Promise<string> {
  const read = await readReset({ channelId: SHEET });
  if (read.status !== 'ready') throw new Error(`not ready: ${JSON.stringify(read)}`);
  return read.seen;
}

export async function begin(requestKey = newKey()): Promise<number> {
  const started = await startReset({ channelId: SHEET, requestKey, seen: await seenNow() });
  if (started.status !== 'started') throw new Error(`not started: ${JSON.stringify(started)}`);
  return started.revision;
}

export async function beginPutBack(revision: number): Promise<number> {
  const preview = await previewPutBack({ channelId: SHEET, revision });
  if (preview.status !== 'ready') throw new Error(JSON.stringify(preview));
  const started = await startPutBack({ channelId: SHEET, revision, requestKey: newKey(), seen: preview.seen });
  if (started.status !== 'started') throw new Error(`not started: ${JSON.stringify(started)}`);
  return started.revision;
}

/** Steps until the operation says something other than `working`. */
export async function run(revision: number): Promise<StepResetResult> {
  for (let i = 0; i < 50; i++) {
    const step = await stepReset({ channelId: SHEET, revision });
    if (step.status !== 'working') return step;
  }
  throw new Error('The operation never ended.');
}

export const reset = async () => {
  const revision = await begin();
  const end = await run(revision);
  if (end.status !== 'done') throw new Error(JSON.stringify(end));
  return revision;
};
export const putBack = async (revision: number) => run(await beginPutBack(revision));

/** Makes the write numbered `at` fail: `refused` before Rock does it, `silent` after. Later ones work. */
export function failWrite(at: number, how: 'refused' | 'silent') {
  const state = { hit: false, count: 0 };
  const wrap = <A extends unknown[]>(write: (...args: A) => Promise<any>) => async (...args: A) => {
    const mine = state.count++ === at;
    if (mine) state.hit = true;
    if (mine && how === 'refused') throw new Error('Rock API error: 500');
    const answer = await write(...args);
    if (mine) throw new Error('socket hang up');
    return answer;
  };
  fakeRock.post = wrap(originals.post);
  fakeRock.patch = wrap(originals.patch);
  fakeRock.del = wrap(originals.del);
  return state;
}

export function healRock() {
  fakeRock.post = originals.post;
  fakeRock.patch = originals.patch;
  fakeRock.del = originals.del;
}

export function quiet() {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
}
