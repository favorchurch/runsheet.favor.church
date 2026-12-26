/**
 * saveDraft (runsheet 542): one request stores a whole draft as one version, stores nothing when
 * someone else changed what it changes, and stores nothing twice when sent again.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { activityDraft, reorderDraft } from './drafts';
import {
  COUNTDOWN,
  EXTRAS,
  FAST_SONGS,
  JOY,
  MEDLEY,
  MESSAGE,
  SERVICE,
  SLOW_ONE,
  SLOW_SONGS,
  draft,
  edit,
  editor,
  fault,
  fields,
  heal,
  order,
  removal,
  rock,
  seed,
  snapshot,
  titles,
  versions,
} from './world';
import { moveActivity } from '@/server-actions/v3/plan/activities';
import { saveDraft } from '@/server-actions/v3/plan/saveDraft';
import { saveField } from '@/server-actions/v3/plan/saveField';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./world').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));

const ada = editor();
const ben = { ...editor(), personId: 707, personIds: [707], contact: { id: 707, fullName: 'Ben Other' } };
const signIn = (who: unknown) => jest.mocked(getRockSession).mockResolvedValue(who as never);

beforeEach(() => {
  seed();
  signIn(ada);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Narrows an answer to one that looked at the draft. */
function answered(result: SaveDraftResult) {
  if (result.status === 'failed') throw new Error(`failed: ${result.error}`);
  return result;
}
const save = async (input: SaveDraftInput) => answered(await saveDraft(input));
const states = (result: SaveDraftResult) => answered(result).items.map((item) => item.state);
const entries = () => versions.flatMap((version) => version.entries);
const summaries = () => entries().map((entry) => entry.summary as string);

/** Another person saves one cell, through the app, so the change log names them. */
async function benSaves(itemId: number, field: string, value: string) {
  signIn(ben);
  const result = await saveField({ channelId: SERVICE, itemId, field, baseValue: fields(itemId)[field] ?? '', value });
  expect(result.status).toBe('saved');
  signIn(ada);
}

describe('who may save', () => {
  it('writes nothing for someone who may only view', async () => {
    signIn({ ...ada, rolesMap: { viewer: ['7001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } });
    const result = await saveDraft(draft(activityDraft()));
    expect(result).toMatchObject({ status: 'failed', reason: 'unauthorized' });
    expect(rock.writes()).toEqual([]);
    expect(versions).toEqual([]);
  });

  it.each([
    ['an empty draft', {}],
    ['a key too long for Rock', { saveKey: 'k'.repeat(41), moves: [{ itemId: 2003, afterItemId: null }] }],
    ['two values for one cell', { fields: [{ itemId: 2001, field: 'AUDIO', baseValue: '', value: 'a' }, { itemId: 2001, field: 'AUDIO', baseValue: '', value: 'b' }] }],
    ['a change to a row it deletes', { fields: [{ itemId: 2001, field: 'AUDIO', baseValue: '', value: 'a' }], deletes: [{ itemId: 2001, baseFields: {} }] }],
    ['two rows directly under the same row', { moves: [{ itemId: 2003, afterItemId: null }, { itemId: 2004, afterItemId: null }] }],
    ['a place under a row it does not make', { moves: [{ itemId: 2003, afterItemId: 'nowhere' }] }],
    ['too many moves', { moves: Array.from({ length: 201 }, (_, i) => ({ itemId: i + 1, afterItemId: null })) }],
  ])('refuses %s before any Rock call', async (_name, changes) => {
    const result = await saveDraft(draft(changes as Partial<SaveDraftInput>));
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(rock.requests).toEqual([]);
  });

  it('refuses markup the rich text guard refuses, in a cell and in a new row, and writes nothing', async () => {
    const cell = await saveDraft(draft({ fields: [edit(COUNTDOWN, 'AUDIO', '<script>x</script>')] }));
    expect(cell).toMatchObject({ status: 'failed', reason: 'rejected', target: { kind: 'field', itemId: COUNTDOWN } });
    const row = await saveDraft(
      draft({
        fields: [edit(COUNTDOWN, 'AUDIO', 'fine')],
        newRows: [{ clientId: 'n1', afterItemId: null, title: 'Fine', durationMinutes: 1, attributeValues: { AUDIO: '<img src=x onerror=1>' } }],
      }),
    );
    expect(row).toMatchObject({ status: 'failed', reason: 'rejected', target: { kind: 'row', clientId: 'n1' } });
    expect(rock.writes()).toEqual([]);
  });

  it('refuses a row on another runsheet and writes nothing', async () => {
    rock.seed(30, 'MNL Other // August 16, 2026 // 1PM');
    const result = await saveDraft(draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'a'), { itemId: 3001, field: 'AUDIO', baseValue: '', value: 'b' }] }));
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(rock.writes()).toEqual([]);
  });
});

describe('one Save', () => {
  it('stores every kind of change as one version', async () => {
    const input = draft(activityDraft());
    const result = await save(input);

    expect(result.status).toBe('saved');
    expect(states(result).every((state) => state === 'stored')).toBe(true);
    expect(titles()).toEqual([
      'Countdown', 'Welcome', 'Fast Songs', 'Angels Medley', 'Slow Songs', 'Slow one', 'The Joy', 'Extras', 'Response', 'Prayer',
    ]);
    const welcome = result.newIds.n1;
    expect(rock.value(welcome, 'DURATION')).toBe('4.500000');
    expect(rock.value(welcome, 'PLATFORM')).toBe('Jo Leader');
    expect(rock.items.get(welcome)!.ForeignKey).toBe('v3op:sd-draft-1:n1');
    expect(rock.value(COUNTDOWN, 'DURATION')).toBe('3.283333');
    expect(Math.round(Number(rock.value(COUNTDOWN, 'DURATION')) * 60)).toBe(197);
    expect(rock.value(COUNTDOWN, 'AUDIO')).toBe('<p>Mics on</p>');
    expect(rock.items.has(MESSAGE)).toBe(false);

    expect(versions).toHaveLength(1);
    expect(result.history).toEqual({ recorded: true, revision: 1 });
    expect(entries().map((entry) => [entry.item_id, entry.field_key])).toEqual([
      [COUNTDOWN, 'DURATION'],
      [COUNTDOWN, 'AUDIO'],
      [welcome, 'activity'],
      [result.newIds.n2, 'activity'],
      [result.newIds.g1, 'activity'],
      [SLOW_ONE, 'DURATION'],
      [JOY, 'order'],
      [MESSAGE, 'activity'],
    ]);
    expect(summaries()).toContain('Added section "Response"');
    expect(summaries()).toContain('Moved "The Joy" down');
    expect(summaries()).toContain('Deleted activity "Message"');

    // Made rows come first and deletes last, as the Apply list takes them.
    expect(result.changes.map((change) => [change.kind, change.itemId])).toEqual([
      ['made', welcome],
      ['made', result.newIds.n2],
      ['made', result.newIds.g1],
      ['field', COUNTDOWN],
      ['field', COUNTDOWN],
      ['field', SLOW_ONE],
      ['deleted', MESSAGE],
    ]);
    expect(result.changes[result.changes.length - 1]).toMatchObject({ title: 'Message', restore: { title: 'Message', durationMinutes: 35 } });
  });

  it('writes fields, then new rows, then section groups, then moves, then deletes', async () => {
    await save(draft(activityDraft()));
    const steps = rock.writes().map((write) => {
      if (write.method === 'DELETE') return 'delete';
      if (write.url === '/ContentChannelItems') return write.body.ForeignKey.includes(':sc-') ? 'group' : 'row';
      if (write.body?.EntityId === undefined && write.body?.Order !== undefined) return 'order';
      return 'value';
    });
    expect(steps.indexOf('value')).toBeLessThan(steps.indexOf('row'));
    expect(steps.lastIndexOf('row')).toBeLessThan(steps.indexOf('group'));
    expect(steps.lastIndexOf('group')).toBeLessThan(steps.lastIndexOf('order'));
    expect(steps.lastIndexOf('order')).toBeLessThan(steps.indexOf('delete'));
  });

  it('leaves the order and times that the same moves made one by one leave', async () => {
    for (const step of ['down', 'down'] as const) await moveActivity({ channelId: SERVICE, itemId: COUNTDOWN, direction: step });
    await moveActivity({ channelId: SERVICE, itemId: MESSAGE, direction: 'up' });
    const oneByOne = titles();

    seed();
    const result = await save(
      draft({ moves: [{ itemId: COUNTDOWN, afterItemId: MEDLEY }, { itemId: MESSAGE, afterItemId: SLOW_ONE }] }),
    );
    expect(result.status).toBe('saved');
    expect(titles()).toEqual(oneByOne);
  });

  it('sends a place, so the same move sent again does not move the row twice', async () => {
    const input = draft({ moves: [{ itemId: MESSAGE, afterItemId: null }, { itemId: COUNTDOWN, afterItemId: EXTRAS }] });
    await save(input);
    const once = titles();
    expect(once[0]).toBe('Message');
    expect(once[once.length - 1]).toBe('Countdown');
    rock.requests.length = 0;
    const again = await save(input);
    expect(again.status).toBe('saved');
    expect(titles()).toEqual(once);
    expect(rock.writes()).toEqual([]);
    expect(versions).toHaveLength(1);
  });

  it('keeps a section value the app does not know as Rock holds it', async () => {
    const result = await save(
      draft({
        fields: [edit(MEDLEY, 'AUDIO', 'loud')],
        newRows: [{ clientId: 'copy', afterItemId: MESSAGE, title: 'Extras again', durationMinutes: 0, attributeValues: { SECTION: 'someday' } }],
        moves: [{ itemId: EXTRAS, afterItemId: null }],
      }),
    );
    expect(result.status).toBe('saved');
    expect(rock.value(EXTRAS, 'SECTION')).toBe('someday');
    expect(rock.value(result.newIds.copy, 'SECTION')).toBe('someday');
  });

  it('refuses a set time that would end before it starts, on the runsheet as the Save leaves it', async () => {
    const tooShort = draft({
      newRows: [{ clientId: 'long', afterItemId: null, title: 'Long intro', durationMinutes: 90 }],
      groups: [{ groupId: 'g1', fields: [{ itemId: FAST_SONGS, field: 'SECTION', baseValue: 'end:75', value: 'end:60' }] }],
    });
    expect(await saveDraft(tooShort)).toMatchObject({ status: 'failed', reason: 'rejected', target: { kind: 'group', groupId: 'g1' } });
    expect(rock.writes()).toEqual([]);
    // The same time fits once the long row is left out.
    expect((await save({ ...tooShort, newRows: [] })).status).toBe('saved');
  });
});

describe('someone else saved first', () => {
  async function conflicting() {
    const input = draft({
      fields: [edit(COUNTDOWN, 'DURATION', '4'), edit(MEDLEY, 'AUDIO', 'mine'), edit(COUNTDOWN, 'AUDIO', 'untouched by Ben')],
      moves: [{ itemId: JOY, afterItemId: null }],
      deletes: [removal(MESSAGE)],
    });
    await benSaves(COUNTDOWN, 'DURATION', '6');
    await benSaves(MESSAGE, 'AUDIO', 'Ben wrote this');
    rock.items.delete(MEDLEY);
    signIn(ben);
    await moveActivity({ channelId: SERVICE, itemId: JOY, direction: 'down' });
    await moveActivity({ channelId: SERVICE, itemId: JOY, direction: 'down' });
    signIn(ada);
    rock.requests.length = 0;
    return input;
  }

  it('writes nothing and names each change with both values and who saved it', async () => {
    const input = await conflicting();
    const recordedBefore = versions.length;
    const result = await save(input);

    expect(result.status).toBe('review');
    expect(rock.writes()).toEqual([]);
    expect(versions).toHaveLength(recordedBefore);
    const by = { personId: 707, displayName: 'Ben Other' };
    expect(result.conflicts).toHaveLength(4);
    expect(result.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'value', itemId: COUNTDOWN, field: 'DURATION', yours: '4', theirs: '6', by: expect.objectContaining(by) }),
        expect.objectContaining({ kind: 'deleted', itemId: MEDLEY, by: null }),
        expect.objectContaining({ kind: 'moved', itemId: JOY, yoursAfterItemId: null, theirsAfterItemId: SLOW_ONE, by: expect.objectContaining(by) }),
        expect.objectContaining({
          kind: 'changed',
          itemId: MESSAGE,
          changes: [{ field: 'AUDIO', base: '', theirs: 'Ben wrote this' }],
          by: expect.objectContaining(by),
        }),
      ]),
    );
    expect(states(result)).toEqual(['review', 'review', 'not-stored', 'review', 'review']);
  });

  it('goes through with the picks, and is checked again against a newer change', async () => {
    const input = await conflicting();
    await save(input);
    const picked: SaveDraftInput = {
      ...input,
      baseOrder: order(),
      // Keep mine for the duration and the delete, drop the change to the row that is gone.
      fields: [{ ...input.fields[0], baseValue: '6' }, input.fields[2]],
      deletes: [removal(MESSAGE)],
    };
    await benSaves(COUNTDOWN, 'DURATION', '7');
    const again = await save(picked);
    expect(again.status).toBe('review');
    expect(again.conflicts).toEqual([expect.objectContaining({ kind: 'value', yours: '4', theirs: '7' })]);
    expect(rock.items.has(MESSAGE)).toBe(true);

    const result = await save({ ...picked, fields: [{ ...picked.fields[0], baseValue: '7' }, picked.fields[1]] });
    expect(result.status).toBe('saved');
    expect(rock.value(COUNTDOWN, 'DURATION')).toBe('4');
    expect(rock.items.has(MESSAGE)).toBe(false);
    expect(titles()[0]).toBe('The Joy');
  });

  it('treats the same value saved by someone else as stored, and records it once', async () => {
    const input = draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'same words')] });
    await benSaves(COUNTDOWN, 'AUDIO', 'same words');
    rock.requests.length = 0;
    const result = await save(input);
    expect(result.status).toBe('saved');
    expect(rock.writes()).toEqual([]);
    expect(versions).toHaveLength(1);
  });

  it('reports a cell someone saved after the check, and leaves their value', async () => {
    heal({
      after: (method, url) => {
        if (method === 'PATCH' && url.startsWith('/AttributeValues/')) {
          heal();
          rock.set(MEDLEY, 'DURATION', '9');
        }
      },
    });
    const result = await save(draft({ fields: [edit(COUNTDOWN, 'DURATION', '4'), edit(MEDLEY, 'DURATION', '8')] }));
    expect(result.status).toBe('partial');
    expect(states(result)).toEqual(['stored', 'review']);
    expect(result.conflicts).toEqual([expect.objectContaining({ kind: 'value', itemId: MEDLEY, yours: '8', theirs: '9' })]);
    expect(rock.value(MEDLEY, 'DURATION')).toBe('9');
  });
});

describe('sent again', () => {
  /** The draft, the rows and version an uncut Save leaves, and how many writes it made. */
  async function uncut(changes = activityDraft) {
    seed();
    heal();
    expect((await save(draft(changes()))).status).toBe('saved');
    return { rows: snapshot(), written: entries().map((entry) => entry.summary).sort(), writes: fault.seen };
  }

  it('leaves the same rows and one version when the same request comes twice', async () => {
    const once = await uncut();
    seed();
    const input = draft(activityDraft());
    await save(input);
    rock.requests.length = 0;
    const again = await save(input);
    expect(again.status).toBe('saved');
    expect(rock.writes()).toEqual([]);
    expect(snapshot()).toEqual(once.rows);
    expect(versions).toHaveLength(1);
    expect(again.changes.length).toBeGreaterThan(0);
  });

  const cuts: Array<['lose' | 'dieAfter', string, () => Partial<SaveDraftInput>]> = [
    ['lose', 'every kind of change', activityDraft],
    ['dieAfter', 'every kind of change', activityDraft],
    ['lose', 'moves past others and a removed heading', reorderDraft],
    ['dieAfter', 'moves past others and a removed heading', reorderDraft],
  ];
  it.each(cuts)('leaves the same rows and one version when the answer is cut at each write in turn (%s, %s)', async (how, _draft, changes) => {
    const whole = await uncut(changes);
    expect(whole.writes).toBeGreaterThan(20);
    const wrong: string[] = [];
    for (let n = 1; n <= whole.writes; n++) {
      seed();
      const input = draft(changes());
      heal({ [how]: n });
      await saveDraft(input).catch(() => null);
      heal();
      const again = await save(input);
      if (again.status !== 'saved') wrong.push(`${n}: ${again.status} ${JSON.stringify(again.items.filter((i) => i.state !== 'stored'))}`);
      if (JSON.stringify(snapshot()) !== JSON.stringify(whole.rows)) wrong.push(`${n}: rows ${titles().join(', ')}`);
      if (versions.length !== 1) wrong.push(`${n}: ${versions.length} versions`);
      else if (JSON.stringify(summaries().sort()) !== JSON.stringify(whole.written)) wrong.push(`${n}: entries ${summaries().join('; ')}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('does not read a group change to a row it made as someone else changing that row', async () => {
    const input = draft({
      newRows: [{ clientId: 'n1', afterItemId: MESSAGE, title: 'Altar call', durationMinutes: 4 }],
      groups: [{ groupId: 'g1', fields: [{ itemId: 'n1', field: 'DURATION', baseValue: '4', value: '6.5' }] }],
    });
    expect((await save(input)).status).toBe('saved');
    rock.requests.length = 0;
    const again = await save(input);
    expect(again.status).toBe('saved');
    expect(rock.writes()).toEqual([]);
  });

  it('does not put back a new row or a change that someone has undone since', async () => {
    const input = draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'mine')], newRows: [{ clientId: 'n1', afterItemId: null, title: 'Prayer', durationMinutes: 3 }] });
    const first = await save(input);
    rock.items.delete(first.newIds.n1);
    rock.set(COUNTDOWN, 'AUDIO', '');
    rock.requests.length = 0;
    expect((await save(input)).status).toBe('saved');
    expect(rock.writes()).toEqual([]);
    expect(titles()).not.toContain('Prayer');
  });

  it('asks before typed text is lost when a new row already stored is sent with other words', async () => {
    const row = { clientId: 'n1', afterItemId: null, title: 'Prayer', durationMinutes: 3 };
    const first = await save(draft({ newRows: [row] }));
    rock.requests.length = 0;
    const again = await save(draft({ baseOrder: [], newRows: [{ ...row, title: 'Longer prayer' }] }));
    expect(again.status).toBe('review');
    expect(again.newIds).toEqual(first.newIds);
    expect(again.conflicts).toEqual([
      expect.objectContaining({ kind: 'value', itemId: first.newIds.n1, field: 'ACTIVITYTITLE', yours: 'Longer prayer', theirs: 'Prayer' }),
    ]);
    expect(rock.writes()).toEqual([]);
  });
});

describe('part way', () => {
  it('lists what is stored and what is not, and Save again sends the rest and stores nothing twice', async () => {
    const refused = `/AttributeValues/${rock.values.find((v) => v.EntityId === MEDLEY && v.AttributeId === 8432)!.Id}`;
    heal({ refuse: (_method, url) => url === refused });
    const input = draft({
      fields: [edit(COUNTDOWN, 'DURATION', '4'), edit(MEDLEY, 'DURATION', '8')],
      newRows: [{ clientId: 'n1', afterItemId: MEDLEY, title: 'Prayer', durationMinutes: 3 }],
    });
    const result = await save(input);
    expect(result.status).toBe('partial');
    expect(states(result)).toEqual(['stored', 'not-stored', 'stored']);
    expect(result.items[1].error).toBeTruthy();
    expect(entries().map((entry) => entry.item_id)).toEqual([COUNTDOWN, result.newIds.n1]);

    heal();
    rock.requests.length = 0;
    const again = await save(input);
    expect(again.status).toBe('saved');
    expect(rock.writes().map((write) => write.url)).toEqual([refused]);
    expect(titles().filter((title) => title === 'Prayer')).toHaveLength(1);
    expect(versions).toHaveLength(2);
    expect(versions[1].entries.map((entry) => entry.item_id)).toEqual([MEDLEY]);
  });

  it('places a row it made on the next send, when the first send could not', async () => {
    const input = draft({
      newRows: [{ clientId: 'n1', afterItemId: 'g1', title: 'Altar call', durationMinutes: 4 }],
      groups: [
        { groupId: 'g1', fields: [], insert: { beforeItemId: MESSAGE, afterItemId: EXTRAS, title: 'Response', section: { kind: 'none' } } },
      ],
    });
    // The new row waits at the end for its heading; Rock refuses the writes that would then move it up.
    let headingMade = false;
    heal({
      after: (method, url, body) => {
        if (method === 'POST' && url === '/ContentChannelItems' && body.ForeignKey.includes(':sc-')) headingMade = true;
      },
      refuse: (method, _url, body) => headingMade && method === 'PATCH' && body?.Order !== undefined,
    });
    const first = await save(input);
    expect(first.status).toBe('partial');
    expect(first.items.map((item) => [item.target.kind, item.state])).toEqual([['row', 'not-stored'], ['group', 'stored']]);
    expect(first.items[0].error).toMatch(/not yet in its place/);
    expect(titles().slice(-3)).toEqual(['Response', 'Message', 'Altar call']);

    heal();
    const again = await save(input);
    expect(again.status).toBe('saved');
    expect(titles().slice(-3)).toEqual(['Response', 'Altar call', 'Message']);
    expect(versions).toHaveLength(1);
  });

  it('starts no write once its time is up, and the next Save does the rest', async () => {
    let now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    heal({ after: () => { now += 15_000; } });
    const input = draft({
      fields: [edit(COUNTDOWN, 'DURATION', '4'), edit(MEDLEY, 'DURATION', '8'), edit(JOY, 'DURATION', '9')],
      newRows: [{ clientId: 'n1', afterItemId: MESSAGE, title: 'Prayer', durationMinutes: 3 }],
      moves: [{ itemId: MESSAGE, afterItemId: null }],
      deletes: [removal(SLOW_ONE)],
    });
    const result = await save(input);
    expect(result.status).toBe('partial');
    expect(states(result)).toEqual(['stored', 'stored', 'stored', 'not-stored', 'not-stored', 'not-stored']);
    expect(rock.writes()).toHaveLength(3);
    expect(result.items[3].error).toMatch(/ran out of time/);

    heal();
    const again = await save(input);
    expect(again.status).toBe('saved');
    expect(titles().slice(0, 2)).toEqual(['Message', 'Prayer']);
    expect(rock.items.has(SLOW_ONE)).toBe(false);
  });

  const group = () => ({
    groupId: 'g1',
    fields: [
      { itemId: FAST_SONGS, field: 'SECTION' as const, baseValue: 'end:75', value: 'end:80' },
      { itemId: SLOW_SONGS, field: 'SECTION' as const, baseValue: 'length:20', value: 'length:25' },
    ],
  });
  const valueUrl = (itemId: number) => `/AttributeValues/${rock.values.find((v) => v.EntityId === itemId && v.AttributeId === 7050)!.Id}`;

  it('puts a whole group back when one of its writes is refused', async () => {
    const second = valueUrl(SLOW_SONGS);
    heal({ refuse: (_method, url) => url === second });
    const result = await save(draft({ groups: [group()] }));
    expect(states(result)).toEqual(['not-stored']);
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('end:75');
    expect(versions).toEqual([]);
  });

  it('says a group is not confirmed when Rock also refuses to put it back', async () => {
    const first = valueUrl(FAST_SONGS);
    const second = valueUrl(SLOW_SONGS);
    let wrote = 0;
    heal({ refuse: (_method, url) => url === second || (url === first && ++wrote > 1) });
    const result = await save(draft({ groups: [group()] }));
    expect(result.status).toBe('partial');
    expect(states(result)).toEqual(['not-confirmed']);
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('end:80');
  });

  it('makes a heading above a row this request makes, and sets a time on it', async () => {
    const result = await save(
      draft({
        // The new row sits under the heading this group makes.
        newRows: [{ clientId: 'n1', afterItemId: 'g1', title: 'Altar call', durationMinutes: 4 }],
        groups: [
          {
            groupId: 'g1',
            fields: [{ itemId: 'n1', field: 'DURATION', baseValue: '4', value: '6.5' }],
            insert: { beforeItemId: 'n1', afterItemId: MESSAGE, title: 'Response', section: { kind: 'length', minutes: 10 } },
          },
        ],
      }),
    );
    expect(result.status).toBe('saved');
    expect(titles().slice(-3)).toEqual(['Message', 'Response', 'Altar call']);
    expect(rock.value(result.newIds.n1, 'DURATION')).toBe('6.500000');
    expect(versions).toHaveLength(1);
  });
});
