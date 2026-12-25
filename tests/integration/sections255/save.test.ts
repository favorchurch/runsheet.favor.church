/**
 * rockBulkSaveRunsheetItems writes SECTION only when the row carries it (runsheet 255): a whole-row
 * save, a Classic save of another cell and a recreated row never blank it. All data is made up.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { classicSaveLockCells } from '@/lib/v3/plan/classicSaveLocks';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockSaveRunsheetItemsFromTable } from '@/server-actions/rockSaveRunsheetItemsFromTable';
import { saveField } from '@/server-actions/v3/plan/saveField';
import type { RunsheetItemRow } from '@/types/Runsheet';
import { OUTLINE, SECTION_ATTRIBUTE, editor, rock } from './rock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./rock').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));

const SERVICE = 20;
const FAST_SONGS = SERVICE * 100 + 2;
const UNKNOWN = SERVICE * 100 + 7;

beforeEach(() => {
  rock.reset();
  rock.seed(SERVICE, 'MNL Sunday Service // August 16, 2026 // 11AM');
  jest.mocked(getRockSession).mockResolvedValue(editor());
});

async function load() {
  const details = await rockGetRunsheetDetails(SERVICE);
  rock.requests.length = 0;
  return details.data!;
}

const sectionValueIds = () => rock.values.filter((v) => v.AttributeId === SECTION_ATTRIBUTE.Id).map((v) => v.Id);
/** Writes that touched a SECTION value, by its AttributeValue id or attribute id. */
const sectionWrites = (ids = sectionValueIds()) =>
  rock.writes().filter((w) => w.body?.AttributeId === SECTION_ATTRIBUTE.Id || ids.some((id) => w.url === `/AttributeValues/${id}`));

const save = async (items: RunsheetItemRow[], columns?: Parameters<typeof rockBulkSaveRunsheetItems>[3]) => {
  const result = await rockBulkSaveRunsheetItems(SERVICE, items, [], columns);
  expect(result.success).toBe(true);
  return result;
};

describe('a whole-row save', () => {
  it('keeps every section value', async () => {
    const data = await load();
    await save(data.items, data.columns);
    expect(rock.outline(SERVICE)).toEqual(OUTLINE);
  });

  it('writes no section value for a row that does not carry one', async () => {
    const data = await load();
    const stripped = data.items.map(({ attributeValues: { SECTION: _gone, ...attributeValues }, ...row }) => ({ ...row, attributeValues }));
    await save(stripped, data.columns);
    expect(rock.outline(SERVICE)).toEqual(OUTLINE);
    expect(sectionWrites()).toEqual([]);
  });

  it.each(['no column list', 'a column list that names SECTION'])('keeps the values from rows without them, given %s', async (given) => {
    const data = await load();
    const stripped = data.items.map(({ attributeValues: { SECTION: _gone, ...attributeValues }, ...row }) => ({ ...row, attributeValues }));
    const columns = given === 'no column list' ? undefined : [...data.columns, { ...SECTION_ATTRIBUTE, id: 7050, key: 'SECTION', name: 'Section' }];
    await save(stripped, columns);
    expect(rock.outline(SERVICE)).toEqual(OUTLINE);
    expect(sectionWrites()).toEqual([]);
  });

  it('never blanks a value from a row holding an empty one', async () => {
    const data = await load();
    const emptied = data.items.map((row) => ({ ...row, attributeValues: { ...row.attributeValues, SECTION: '' } }));
    await save(emptied, data.columns);
    expect(rock.outline(SERVICE)).toEqual(OUTLINE);
    expect(sectionWrites()).toEqual([]);
  });

  it('writes a value the row does carry, though no column list names it', async () => {
    const data = await load();
    const changed = data.items.map((row) => (row.id === FAST_SONGS ? { ...row, attributeValues: { ...row.attributeValues, SECTION: 'length:30' } } : row));
    await save(changed, data.columns);
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('length:30');
  });
});

describe('a Classic save of another cell', () => {
  it('leaves the section values alone', async () => {
    const data = await load();
    const rows = data.items.map((row) => ({
      ...row,
      attributeValues: { ...row.attributeValues, AUDIO: 'Click' },
      changedKeys: ['AUDIO', 'order'],
    }));
    const result = await rockSaveRunsheetItemsFromTable(SERVICE, rows, [], data.columns);
    expect(result.success).toBe(true);
    expect(rock.value(FAST_SONGS, 'AUDIO')).toBe('Click');
    expect(rock.outline(SERVICE)).toEqual(OUTLINE);
    expect(sectionWrites()).toEqual([]);
  });

  it('turns a heading back into an activity only when SECTION is a changed cell', async () => {
    const data = await load();
    const row = data.items.find((item) => item.id === FAST_SONGS)!;
    await save([{ ...row, attributeValues: { ...row.attributeValues, SECTION: '' }, changedKeys: ['SECTION'] }]);
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('');
    expect(rock.value(UNKNOWN, 'SECTION')).toBe('someday');
  });

  it('locks the section cell of a whole row that carries a value', () => {
    const fields = (attributeValues: Record<string, string>) => {
      const row = { id: 1, attributeValues };
      return classicSaveLockCells([row]).map((cell) => cell.field);
    };
    expect(fields({ SECTION: 'end:75' })).toContain('SECTION');
    expect(fields({})).not.toContain('SECTION');
  });
});

describe('a recreated or new row', () => {
  it.each([[['AUDIO']], [undefined]])('gets its section value back (changed keys %j)', async (changedKeys) => {
    const data = await load();
    const row = data.items.find((item) => item.id === FAST_SONGS)!;
    await rock.delete(`/ContentChannelItems/${FAST_SONGS}`);
    const result = await save([{ ...row, changedKeys }], data.columns);
    const made = result.results![0].rockId!;
    expect(made).not.toBe(FAST_SONGS);
    expect(rock.value(made, 'SECTION')).toBe('end:75');
  });

  it('is written with its value even when its changed keys do not name SECTION', async () => {
    const data = await load();
    const row = data.items.find((item) => item.id === FAST_SONGS)!;
    const result = await save([{ ...row, id: 'new_1', isNew: true, changedKeys: ['ACTIVITYTITLE'] }], data.columns);
    const made = result.results![0].rockId!;
    expect(rock.values.filter((v) => v.EntityId === made && v.AttributeId === SECTION_ATTRIBUTE.Id).map((v) => v.Value)).toEqual(['end:75']);
  });

  it('gets exactly one section value when no column list is sent', async () => {
    const data = await load();
    const row = data.items.find((item) => item.id === FAST_SONGS)!;
    const result = await save([{ ...row, id: 'new_2', isNew: true }]);
    const made = result.results![0].rockId!;
    expect(rock.values.filter((v) => v.EntityId === made && v.AttributeId === SECTION_ATTRIBUTE.Id).map((v) => v.Value)).toEqual(['end:75']);
  });
});

describe('saveField on SECTION with no SECTION field in Rock', () => {
  it('never reports a save, and writes no value', async () => {
    rock.reset({ sectionField: false });
    rock.seed(SERVICE, 'MNL Sunday Service // August 16, 2026 // 11AM', [{ title: 'Welcome', minutes: 5 }]);
    const result = await saveField({ channelId: SERVICE, itemId: SERVICE * 100 + 1, field: 'SECTION', baseValue: '', value: 'none' });
    expect(result.status).not.toBe('saved');
    expect(rock.writes().filter((w) => w.url.startsWith('/AttributeValues'))).toEqual([]);
  });
});

describe('with no SECTION field in Rock', () => {
  const PLAIN = [{ title: 'Welcome', minutes: 5 }, { title: 'Message', minutes: 35 }];

  /** Every request of a load and of a whole-row save of a runsheet with no sections. */
  async function requests(sectionField: boolean) {
    rock.reset({ sectionField });
    rock.seed(SERVICE, 'MNL Sunday Service // August 16, 2026 // 11AM', PLAIN);
    const details = await rockGetRunsheetDetails(SERVICE);
    await rockBulkSaveRunsheetItems(SERVICE, details.data!.items, [], details.data!.columns);
    return { data: details.data!, requests: rock.requests.map((r) => [r.method, r.url, r.body]) };
  }

  it('reads and saves with the same requests, and sectionsEnabled is not set', async () => {
    const without = await requests(false);
    const withField = await requests(true);
    expect(without.data).not.toHaveProperty('sectionsEnabled');
    expect(withField.data).toHaveProperty('sectionsEnabled', true);
    expect(without.requests).toEqual(withField.requests);
    expect(without.data.items).toEqual(withField.data.items);
    for (const row of without.data.items) expect(row.attributeValues).not.toHaveProperty('SECTION');
  });

  it('sends nothing extra for a row that claims a section', async () => {
    rock.reset({ sectionField: false });
    rock.seed(SERVICE, 'MNL Sunday Service // August 16, 2026 // 11AM', PLAIN);
    const data = await load();
    await save(data.items, data.columns);
    const plain = rock.requests.map((r) => [r.method, r.url]);
    rock.requests.length = 0;
    await save(data.items.map((row) => ({ ...row, attributeValues: { ...row.attributeValues, SECTION: 'end:5' } })), data.columns);
    expect(rock.requests.map((r) => [r.method, r.url])).toEqual(plain);
  });
});
