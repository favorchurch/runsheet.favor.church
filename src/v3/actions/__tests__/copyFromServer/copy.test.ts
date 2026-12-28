import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import * as operations from '@/server-actions/v3/plan/operations';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, editorSession, fakeRock, isItemRead, unconfigureStore } from '@/server-actions/v3/plan/__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

import { landCopyFrom } from '../../copyFrom';
import { applyCopyFrom, previewCopyFrom } from '../../server/copyRows';

const originalEnv = { ...process.env };
const originals = { get: fakeRock.get, post: fakeRock.post, patch: fakeRock.patch };
const EXTRA = [
  { Id: 7700, Key: 'SECTION', Name: 'Section', FieldTypeId: 1 },
  { Id: 7701, Key: 'PREACHERNOTES', Name: 'Preacher Notes', FieldTypeId: 1 },
  { Id: 7702, Key: 'NOTES', Name: 'Team Notes', FieldTypeId: 1 },
];
const SOURCE = 42;
const HERE = 44;
/** This runsheet starts at 10:00 AM. */
const TEN = 600;

function add(channelId: number, id: number, title: string, duration: string, more: Record<string, string> = {}) {
  fakeRock.addItem(channelId, id, id, { ACTIVITYTITLE: title, DURATION: duration, ...more }, title);
}
const heading = (channelId: number, id: number, title: string, section: string) => add(channelId, id, title, '0', { SECTION: section });

beforeEach(() => {
  fakeDataCache.reset();
  ATTRIBUTES.push(...EXTRA);
  unconfigureStore();
  fakeRock.reset();
  fakeRock.addChannel(SOURCE, 'MNL Service // August 9, 2026 // 9AM');
  fakeRock.addChannel(HERE, 'MNL Service // August 16, 2026 // 11AM');
  (fakeRock.channels.get(SOURCE) as any).ForeignKey = '8:00:00 AM';
  (fakeRock.channels.get(HERE) as any).ForeignKey = '10:00:00 AM';
  fakeRock.nextId = 2000;
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  ATTRIBUTES.splice(ATTRIBUTES.length - EXTRA.length, EXTRA.length);
  Object.assign(fakeRock, originals);
  process.env = { ...originalEnv };
});

const selection = (itemIds: number[], includePeople = false) => ({ sourceId: SOURCE, targetId: HERE, itemIds, includePeople });

async function preview(itemIds: number[], includePeople = false) {
  const result = await previewCopyFrom(selection(itemIds, includePeople));
  if (!result.success) throw new Error(result.error);
  return result.preview;
}

async function copy(itemIds: number[], replaceFields: string[] = [], includePeople = false) {
  const { fingerprint } = await preview(itemIds, includePeople);
  return applyCopyFrom({ ...selection(itemIds, includePeople), fingerprint, replaceFields });
}

const titlesHere = () => fakeRock.channelItems(HERE).map((item) => item.Title);
const rowHere = (title: string) => fakeRock.channelItems(HERE).find((item) => item.Title === title)!.Id;
/** Everything sent to Rock, as one string to look for what must never be in it. */
const sent = () => JSON.stringify(fakeRock.dataWrites());
const sentAttributes = () => fakeRock.dataWrites().flatMap((write) => {
  const body = write.body as { AttributeId?: number } | undefined;
  return body?.AttributeId ? [body.AttributeId] : [];
});

/** Makes Rock refuse the writes that match. */
function refuse(method: 'post' | 'patch', matches: (url: string, body: any) => boolean) {
  const original = originals[method];
  fakeRock[method] = async (url, body) => {
    if (matches(url, body)) throw new Error('Rock API error: 500');
    return original(url, body);
  };
}

describe('preview and apply', () => {
  beforeEach(() => {
    add(SOURCE, 1, 'Huddle', '5');
    add(SOURCE, 2, 'Sermon', '45');
    add(SOURCE, 3, 'Not chosen', '5');
    add(HERE, 101, 'Sermon', '40');
    add(HERE, 102, 'Announcements', '5');
  });

  it('writes nothing until applied, then only the chosen rows', async () => {
    const { rows } = await preview([1, 2]);
    expect(rows.map((row) => row.kind)).toEqual(['add', 'conflict']);
    expect(fakeRock.writes).toEqual([]);

    expect(await copy([1, 2], ['2:DURATION'])).toMatchObject({ added: 1, updated: 1, failures: [] });
    expect(titlesHere()).toEqual(['Sermon', 'Announcements', 'Huddle']);
    expect(fakeRock.value(101, 'DURATION')).toBe('45');
  });

  it.each([
    ['the source', 3],
    ['this runsheet', 102],
  ])('asks for a new preview when %s changed in between, also outside the chosen rows', async (_side, changed) => {
    const { fingerprint } = await preview([1]);
    fakeRock.setValue(changed, 'DURATION', '9');

    const result = await applyCopyFrom({ ...selection([1]), fingerprint, replaceFields: [] });

    expect(result).toMatchObject({ added: 0, error: expect.stringMatching(/changed since preview/) });
    expect(fakeRock.dataWrites()).toEqual([]);
  });
});

describe('what comes along', () => {
  beforeEach(() => {
    add(SOURCE, 1, 'Worship', '20', {
      SONGITEMID: '555', DESCRIPTION: 'Detail text', NOTES: 'Lights low', PLATFORM: 'Jo Leader',
      PREACHERNOTES: 'SECRET NOTES', SIBLINGKEY: 'sibling-worship',
    });
    add(SOURCE, 2, 'Roster: Preacher', '0', { PLATFORM: 'Pat Preacher' });
    add(SOURCE, 3, 'Sermon', '45', { DESCRIPTION: 'Series 3', SIBLINGKEY: 'sibling-sermon' });
    (fakeRock.items.get(1) as any).StartDateTime = '2026-08-09T08:00:00';
    add(HERE, 101, 'Sermon', '45');
  });

  it('brings title, length, song, detail and team notes, and no preacher notes, key roles, roster or start time', async () => {
    expect(await copy([1, 3])).toMatchObject({ added: 1, updated: 1, failures: [] });

    const added = rowHere('Worship');
    expect(['DURATION', 'SONGITEMID', 'DESCRIPTION', 'NOTES'].map((key) => fakeRock.value(added, key))).toEqual(['20', '555', 'Detail text', 'Lights low']);
    expect(titlesHere()).toEqual(['Sermon', 'Worship']);
    expect(sent()).not.toMatch(/SECRET NOTES|Preacher|2026-08-09/);
    expect(sentAttributes()).not.toContain(7701);
  });

  it('does not take a roster row even when its id is chosen', async () => {
    expect(await previewCopyFrom(selection([2]))).toMatchObject({ success: false });
  });

  it.each([
    [false, undefined],
    [true, 'Jo Leader'],
  ])('brings people only when ticked (%s)', async (includePeople, people) => {
    await copy([1], [], includePeople);

    expect(fakeRock.value(rowHere('Worship'), 'PLATFORM')).toBe(people);
  });

  it('never writes the link to the other service', async () => {
    expect(await copy([1, 3])).toMatchObject({ added: 1, updated: 1, failures: [] });

    expect(sentAttributes()).not.toContain(7003);
    expect(sent()).not.toContain('sibling-');
  });
});

describe('section headings and where rows land', () => {
  it('brings headings and set times, and places every row by walkRows, also after a set end', async () => {
    add(SOURCE, 1, 'Welcome', '5');
    heading(SOURCE, 2, 'Word', 'end:75');
    add(SOURCE, 3, 'Sermon', '10');
    add(HERE, 101, 'Pre-service', '30');
    heading(HERE, 102, 'Worship', 'end:60');
    add(HERE, 103, 'Songs', '5');

    const { rows, here } = await preview([1, 2, 3]);
    const { places } = landCopyFrom(here, rows, new Set());

    // Welcome follows Songs; Word starts at Worship's set end of 60, not at Welcome's end of 40.
    expect([1, 2, 3].map((id) => places.get(id))).toEqual([
      { number: 4, startMinutes: TEN + 35 },
      { number: 5, startMinutes: TEN + 60 },
      { number: 6, startMinutes: TEN + 60 },
    ]);
    expect(await copy([1, 2, 3])).toMatchObject({ added: 3, updated: 0, failures: [] });
    expect(fakeRock.value(rowHere('Word'), 'SECTION')).toBe('end:75');
  });

  it('moves the rows below when a ticked replacement changes a length', async () => {
    add(SOURCE, 1, 'Pre-service', '45');
    add(SOURCE, 2, 'Huddle', '5');
    add(HERE, 101, 'Pre-service', '30');

    const { rows, here } = await preview([1, 2]);

    expect(landCopyFrom(here, rows, new Set()).places.get(2)).toEqual({ number: 2, startMinutes: TEN + 30 });
    const ticked = landCopyFrom(here, rows, new Set(['1:DURATION'])).places;
    expect(ticked.get(1)).toEqual({ number: 1, startMinutes: TEN });
    expect(ticked.get(2)).toEqual({ number: 2, startMinutes: TEN + 45 });
  });

  it('does not add a heading whose set end comes before the new rows above it end, and says why', async () => {
    add(SOURCE, 1, 'Long block', '30');
    heading(SOURCE, 2, 'Word', 'end:75');
    add(HERE, 101, 'Pre-service', '60');

    expect((await preview([1, 2])).rows[1]).toMatchObject({ kind: 'conflict', notes: ['“Word” would end at or before it starts.'] });
    expect(await copy([1, 2])).toMatchObject({ added: 1, updated: 0, failures: [] });
    expect(titlesHere()).toEqual(['Pre-service', 'Long block']);
  });

  it('checks a heading against the lengths the ticked replacements leave, whatever the source order', async () => {
    heading(SOURCE, 1, 'Word', 'end:75');
    add(SOURCE, 2, 'Pre-service', '90');
    add(HERE, 101, 'Pre-service', '60');

    const { rows, here } = await preview([1, 2]);
    expect(landCopyFrom(here, rows, new Set(['2:DURATION'])).tooEarly).toEqual(new Set([1]));

    expect(await copy([1, 2], ['2:DURATION'])).toMatchObject({
      added: 0,
      updated: 1,
      failures: ['Word: “Word” would end at or before it starts.'],
    });
    expect(titlesHere()).toEqual(['Pre-service']);
  });

  describe('where sections are not switched on', () => {
    const UNAVAILABLE = "Section time isn't available in this service.";

    beforeEach(() => {
      fakeRock.get = async (url, params) => {
        const found = await originals.get(url, params);
        return url === '/Attributes' && String(params?.$filter).includes(`'${HERE}'`) ? found.filter((a: { Key: string }) => a.Key !== 'SECTION') : found;
      };
    });

    it('copies no heading and says so, but copies the rows', async () => {
      heading(SOURCE, 1, 'Word', 'end:75');
      add(SOURCE, 2, 'Sermon', '10');
      add(HERE, 101, 'Pre-service', '60');

      expect((await preview([1, 2])).rows[0]).toMatchObject({ kind: 'conflict', notes: [UNAVAILABLE] });
      expect(await copy([1, 2])).toMatchObject({ added: 1, updated: 0, failures: [] });
      expect(titlesHere()).toEqual(['Pre-service', 'Sermon']);
    });

    it('does not turn an activity linked to the heading into it', async () => {
      add(SOURCE, 1, 'Word', '0', { SECTION: 'end:75', SIBLINGKEY: 'k' });
      add(HERE, 101, 'Message', '35', { SIBLINGKEY: 'k' });

      expect((await preview([1])).rows[0]).toMatchObject({ kind: 'conflict', updates: [], notes: [UNAVAILABLE] });
    });
  });
});

it('refuses a replacement the preview did not offer, and writes nothing', async () => {
  add(SOURCE, 1, 'Sermon', '45', { DESCRIPTION: 'New detail' });
  add(HERE, 101, 'Sermon', '40');
  const { fingerprint } = await preview([1]);
  const result = await applyCopyFrom({ ...selection([1]), fingerprint, replaceFields: ['1:PREACHERNOTES'] });
  expect(result).toMatchObject({ added: 0, updated: 0, addedItemIds: [], updatedRows: [] });
  expect(result.error).toBeTruthy();
  expect(fakeRock.value(101, 'DESCRIPTION') ?? '').toBe('');
});

describe('rows linked within their own day', () => {
  it('matches a same-title row of another day although each has its own link', async () => {
    add(SOURCE, 1, 'Sermon', '45', { DESCRIPTION: 'New detail', SIBLINGKEY: 'last-week' });
    add(HERE, 101, 'Sermon', '45', { SIBLINGKEY: 'this-week' });
    expect((await preview([1])).rows[0]).toMatchObject({ kind: 'update', targetId: 101, notes: [] });
  });
});

describe('a copy that finishes only partly', () => {
  beforeEach(() => {
    add(SOURCE, 1, 'Huddle', '5');
    add(SOURCE, 2, 'Sermon', '45', { DESCRIPTION: 'New detail' });
    add(SOURCE, 3, 'Offering', '5');
    add(HERE, 101, 'Sermon', '40', { DESCRIPTION: 'Old detail' });
  });

  it('puts the failed row back and names the rows that were not copied', async () => {
    refuse('patch', (url, body) => url.startsWith('/AttributeValues/') && body.Value === 'New detail');

    const result = await copy([1, 2, 3], ['2:DURATION', '2:DESCRIPTION']);

    expect(result).toMatchObject({ added: 0, updated: 0, error: expect.stringMatching(/Could not finish this copy/) });
    expect(result.failures).toEqual([
      'Sermon · Detail: The copy was interrupted. This row was put back to how it was.',
      'Huddle: Not copied.',
      'Offering: Not copied.',
    ]);
    expect([fakeRock.value(101, 'DURATION'), fakeRock.value(101, 'DESCRIPTION')]).toEqual(['40', 'Old detail']);
    expect(titlesHere()).toEqual(['Sermon']);
  });

  it('keeps what went in, removes the half-added row and names the rest', async () => {
    refuse('post', (url, body) => url === '/ContentChannelItems' && body.Title === 'Offering');
    add(SOURCE, 4, 'Closing', '5');

    const result = await copy([1, 3, 4]);

    expect(result).toMatchObject({ added: 1, error: expect.stringMatching(/Could not finish this copy/) });
    expect(result.failures).toEqual([expect.stringMatching(/^Offering: /), 'Closing: Not copied.']);
    expect(titlesHere()).toEqual(['Sermon', 'Huddle']);
  });

  it('says which row to check when adding it was cut off, and names the rest', async () => {
    const real = operations.appendCopiedActivity;
    const append = jest.spyOn(operations, 'appendCopiedActivity')
      .mockImplementationOnce(real)
      .mockImplementationOnce(async () => { throw new Error('socket hang up'); });
    add(SOURCE, 4, 'Closing', '5');

    const result = await copy([1, 3, 4]);
    append.mockRestore();

    expect(result).toMatchObject({ added: 1, error: expect.stringMatching(/Could not finish this copy/) });
    expect(result.failures).toEqual(['Offering: The copy was interrupted. Check whether it was added.', 'Closing: Not copied.']);
  });
});

describe('what the copy says it wrote, for Undo', () => {
  beforeEach(() => {
    add(SOURCE, 1, 'Huddle', '5');
    add(SOURCE, 2, 'Sermon', '45', { DESCRIPTION: 'New detail' });
    add(SOURCE, 3, 'Offering', '5');
    add(HERE, 101, 'Sermon', '40', { DESCRIPTION: 'Old detail' });
  });

  const minutes = { itemId: 101, fields: [{ key: 'DURATION', before: '40', now: '45' }] };

  it('lists the added row and the written fields of the updated one', async () => {
    const result = await copy([1, 2], ['2:DURATION']);

    expect(result).toEqual({ added: 1, updated: 1, failures: [], addedItemIds: [rowHere('Huddle')], updatedRows: [minutes] });
  });

  it('still lists what stayed when the copy stops part way, and not the row removed again', async () => {
    refuse('post', (url, body) => url === '/ContentChannelItems' && body.Title === 'Offering');

    const result = await copy([1, 2, 3], ['2:DURATION']);

    expect(result).toMatchObject({ error: expect.any(String), addedItemIds: [rowHere('Huddle')], updatedRows: [minutes] });
    expect(titlesHere()).toEqual(['Sermon', 'Huddle']);
  });

  it.each([
    ['was put back', 'New detail', /put back to how it was/],
    ['could not be put back', 'Old detail', /could not be fully put back/],
  ])('does not list a row that %s', async (_what, alsoRefused, says) => {
    refuse('patch', (url, body) => url.startsWith('/AttributeValues/') && (body.Value === 'New detail' || body.Value === alsoRefused || (alsoRefused === 'Old detail' && body.Value === '40')));

    const result = await copy([2], ['2:DURATION', '2:DESCRIPTION']);

    expect(result.failures).toEqual([expect.stringMatching(says)]);
    expect(result).toMatchObject({ updated: 0, addedItemIds: [], updatedRows: [] });
  });

  it('leaves out a field that was already saved by someone else', async () => {
    fakeRock.get = async (url, params) => {
      if (isItemRead(url, params, 101)) fakeRock.setValue(101, 'DURATION', '45');
      return originals.get(url, params);
    };

    expect(await copy([2], ['2:DURATION'])).toMatchObject({ failures: [], updatedRows: [] });
  });

  it('gives the stored value of a song that was never picked', async () => {
    add(SOURCE, 4, 'Worship', '10', { SONGITEMID: '555' });
    add(HERE, 104, 'Worship', '10', { SONGITEMID: '0' });

    expect(await copy([4])).toEqual({
      added: 0,
      updated: 1,
      failures: [],
      addedItemIds: [],
      updatedRows: [{ itemId: 104, fields: [{ key: 'SONGITEMID', before: '0', now: '555' }] }],
    });
  });
});
