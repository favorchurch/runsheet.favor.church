import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import type { ApplyChange, ApplyFit, ApplySelection } from '@/lib/v3/apply/types';
import { fakeDataCache } from '../plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, configureStore, editorSession, fakeRock } from '../plan/__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

import { applyToTarget, readApplyTarget } from './index';

const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const originals = { get: fakeRock.get };
const SECTION_ATTRIBUTE = { Id: 7700, Key: 'SECTION', Name: 'Section', FieldTypeId: 1 };
const NINE = 42;
const ELEVEN = 44;
const DAY = 'August 16, 2026';

const CONVERT: ApplyChange[] = [
  { id: '2:SECTION', kind: 'field', itemId: 2, field: 'SECTION', before: '', after: 'end:75' },
  { id: '2:DURATION', kind: 'field', itemId: 2, field: 'DURATION', before: '18', after: '0' },
];

function add(channelId: number, id: number, order: number, title: string, duration: string, more: Record<string, string> = {}) {
  fakeRock.addItem(channelId, id, order, { ACTIVITYTITLE: `<p>${title}</p>`, DURATION: duration, ...more }, title);
}

/** The 9AM sheet as saved, and an 11AM one, starting 10:00 AM, still holding the ordinary activity. */
function seed() {
  fakeRock.reset();
  fakeRock.addChannel(NINE, `MNL Service // ${DAY} // 9AM`);
  fakeRock.addChannel(ELEVEN, `MNL Service // ${DAY} // 11AM`);
  (fakeRock.channels.get(NINE) as any).ForeignKey = '8:00:00 AM';
  (fakeRock.channels.get(ELEVEN) as any).ForeignKey = '10:00:00 AM';
  add(NINE, 1, 1, 'Pre-service', '60');
  add(NINE, 2, 2, 'Fast Songs', '0', { SECTION: 'end:75' });
  add(ELEVEN, 101, 1, 'Pre-service', '60');
  add(ELEVEN, 102, 2, 'Fast Songs', '18', { PLATFORM: 'Sam Giver' });
  fakeRock.nextId = 2000;
}

beforeEach(() => {
  fakeDataCache.reset();
  ATTRIBUTES.push(SECTION_ATTRIBUTE);
  seed();
  configureStore();
  const storeFetch = global.fetch;
  global.fetch = (async (url: string, init?: RequestInit) =>
    String(url).includes('presence') ? ({ ok: true, status: 200, text: async () => '[]' } as Response) : storeFetch(url, init)) as typeof fetch;
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  ATTRIBUTES.splice(ATTRIBUTES.indexOf(SECTION_ATTRIBUTE), 1);
  Object.assign(fakeRock, originals);
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

async function read(changes: ApplyChange[] = CONVERT): Promise<ApplyFit[]> {
  const result = await readApplyTarget({ sourceChannelId: NINE, targetChannelId: ELEVEN, changes });
  if (!result.success) throw new Error(result.error);
  return result.fits;
}

const selectionOf = (fits: ApplyFit[]): ApplySelection[] =>
  fits.flatMap((fit) => ('seen' in fit ? [{ id: fit.id, targetItemId: fit.targetItemId, seen: fit.seen }] : []));

async function apply(changes: ApplyChange[] = CONVERT, selected?: ApplySelection[]) {
  const result = await applyToTarget({ sourceChannelId: NINE, targetChannelId: ELEVEN, changes, selected: selected ?? selectionOf(await read(changes)) });
  if (!result.success) throw new Error(result.error);
  return result.outcomes;
}

describe('Apply with a section change', () => {
  it('offers a convert on the ordinary row and carries the stored value', async () => {
    expect((await read()).map((fit) => [fit.id, fit.fit])).toEqual([
      ['2:SECTION', 'ready'],
      ['2:DURATION', 'ready'],
    ]);

    expect((await apply()).map((o) => o.status)).toEqual(['saved', 'saved']);

    expect(fakeRock.value(102, 'SECTION')).toBe('end:75');
    expect(fakeRock.value(102, 'DURATION')).toBe('0');
    expect(fakeRock.value(102, 'PLATFORM')).toBe('Sam Giver');
  });

  it('shows what the other service holds as its own clock time', async () => {
    fakeRock.setValue(102, 'SECTION', 'end:80');
    const change: ApplyChange[] = [{ id: '2:SECTION', kind: 'field', itemId: 2, field: 'SECTION', before: 'end:70', after: 'end:75' }];

    expect(await read(change)).toEqual([expect.objectContaining({ fit: 'replace', current: 'Ends 11:20 AM' })]);
  });

  it('finds a heading already converted there when the request is read again', async () => {
    fakeRock.setValue(102, 'SECTION', 'end:75');

    expect((await read()).map((fit) => fit.fit)).toEqual(['same', 'ready']);
  });

  it('keeps the minutes when the section itself is refused', async () => {
    fakeRock.setValue(101, 'DURATION', '90');

    const outcomes = await apply();

    expect(outcomes).toEqual([
      { id: '2:SECTION', status: 'left', reason: '“Fast Songs” would end at or before it starts.' },
      { id: '2:DURATION', status: 'left', reason: 'Not applied, because this did not become a section in 11AM.' },
    ]);
    expect(fakeRock.value(102, 'DURATION')).toBe('18');
  });

  it('keeps the minutes when the convert comes after them in the list and is refused', async () => {
    fakeRock.setValue(101, 'DURATION', '90');

    expect((await apply([CONVERT[1], CONVERT[0]])).map((o) => o.status)).toEqual(['left', 'left']);
    expect(fakeRock.value(102, 'DURATION')).toBe('18');
  });

  it('keeps the minutes when the Section time row is not ticked', async () => {
    const selected = selectionOf(await read()).filter((selection) => selection.id === '2:DURATION');

    expect(await apply(CONVERT, selected)).toEqual([{ id: '2:DURATION', status: 'left', reason: 'Not applied, because this did not become a section in 11AM.' }]);
    expect(fakeRock.value(102, 'DURATION')).toBe('18');
  });

  it('keeps the minutes in a service that cannot take a section', async () => {
    fakeRock.get = async (url, params) => {
      const found = await originals.get(url, params);
      return url === '/Attributes' && String(params?.$filter).includes(`'${ELEVEN}'`) ? found.filter((a: { Key: string }) => a.Key !== 'SECTION') : found;
    };

    expect((await apply()).map((o) => [o.id, o.status])).toEqual([['2:DURATION', 'left']]);
    expect(fakeRock.value(102, 'DURATION')).toBe('18');
  });

  it('checks a set end against the minutes applied with it', async () => {
    fakeRock.setValue(101, 'DURATION', '90');
    const changes: ApplyChange[] = [...CONVERT, { id: '1:DURATION', kind: 'field', itemId: 1, field: 'DURATION', before: '90', after: '60' }];

    expect((await apply(changes)).map((o) => o.status)).toEqual(['saved', 'saved', 'saved']);
  });

  it('pairs a heading only with a heading of the same title', async () => {
    fakeRock.setValue(102, 'SECTION', 'length:30');
    add(ELEVEN, 103, 3, 'Fast Songs', '7');
    const change: ApplyChange[] = [{ id: '2:SECTION', kind: 'field', itemId: 2, field: 'SECTION', before: 'length:30', after: 'end:75' }];

    expect(await read(change)).toEqual([expect.objectContaining({ fit: 'ready', targetItemId: 102 })]);
  });

  it('does not delete an activity for a heading of the same title deleted here', async () => {
    const change: ApplyChange[] = [{ id: '9:', kind: 'delete', itemId: 9, title: 'Fast Songs', section: true }];

    expect(await read(change)).toEqual([{ id: '9:', fit: 'missing' }]);
  });

  it('says a service without the SECTION field cannot take it, and writes nothing there', async () => {
    fakeRock.get = async (url, params) => {
      const found = await originals.get(url, params);
      return url === '/Attributes' && String(params?.$filter).includes(`'${ELEVEN}'`) ? found.filter((a: { Key: string }) => a.Key !== 'SECTION') : found;
    };

    expect((await read([CONVERT[0]]))[0]).toEqual({ id: '2:SECTION', fit: 'refused', reason: "Section time isn't available in this service." });
  });
});
