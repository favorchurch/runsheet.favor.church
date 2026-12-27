/**
 * saveDraft (runsheet 542) where sends, people and time get in each other's way. All data is made up.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { deleteActivity, moveActivity } from '@/server-actions/v3/plan/activities';
import { reorderDraft } from './drafts';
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
  ada,
  ben,
  benSaves,
  draft,
  edit,
  entries,
  heal,
  id,
  order,
  removal,
  rock,
  save,
  saveDraft,
  seed,
  signIn,
  states,
  summaries,
  titles,
  versions,
  type Draft,
} from './world';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./world').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));

beforeEach(() => {
  seed();
  signIn(ada);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const byBen = expect.objectContaining({ personId: 707, displayName: 'Ben Other', changedAt: expect.stringMatching(/^2026-08-16T/) });
const newRow = (clientId: string, afterItemId: number | string | null, title = 'Prayer', more: Draft = {}) => ({
  clientId,
  afterItemId,
  title,
  durationMinutes: 3,
  ...more,
});
const heading = (groupId: string, beforeItemId: number | null, afterItemId: number | null) => ({
  groupId,
  fields: [],
  insert: { beforeItemId, afterItemId, title: 'Response', section: { kind: 'none' } },
});
const sectionCell = (itemId: number, baseValue: string, value: string) => ({ itemId, field: 'SECTION', baseValue, value });
const rowId = (title: string) => rock.rows(SERVICE).find((row) => row.Title === title)?.Id;
const isOrderWrite = (method: string, body: any) => method === 'PATCH' && body?.Order !== undefined;

/** Refuses the writes that would move the row to its place, once its own create call has been answered. */
function refusePlacing(created: (foreignKey: string) => boolean) {
  let made = false;
  heal({
    after: (method, url, body) => {
      if (method === 'POST' && url === '/ContentChannelItems' && created(body.ForeignKey)) made = true;
    },
    refuse: (method, _url, body) => made && isOrderWrite(method, body),
  });
}

/** The clock jumps past the whole time budget right after the first write that `when` accepts. */
function timeRunsOut(when: (method: string, url: string, body: any) => boolean) {
  let now = Date.now();
  let at = -1;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  heal({
    after: (method, url, body) => {
      if (at < 0 && when(method, url, body)) {
        now += 50_000;
        at = rock.writes().length;
      }
    },
  });
  /** The writes started after that one. */
  return () => (at < 0 ? null : rock.writes().slice(at));
}

describe('the same key, another send', () => {
  it('writes a value typed over what an earlier send stored', async () => {
    await save(draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'a')] }));
    expect((await save(draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'b')] }))).status).toBe('saved');
    expect(rock.value(COUNTDOWN, 'AUDIO')).toBe('b');
  });

  it('moves a row back under an anchor it was stored under before', async () => {
    for (const anchor of [MEDLEY, EXTRAS, MEDLEY]) {
      expect((await save(draft({ moves: [{ itemId: MESSAGE, afterItemId: anchor }] }))).status).toBe('saved');
      expect(order()[order().indexOf(anchor) + 1]).toBe(MESSAGE);
    }
  });

  it('writes a cell set again after another person put it back', async () => {
    const first = edit(COUNTDOWN, 'AUDIO', 'a');
    await save(draft({ fields: [first] }));
    await benSaves(COUNTDOWN, 'AUDIO', first.baseValue);

    const again = await save(draft({ fields: [{ ...edit(COUNTDOWN, 'AUDIO', 'a'), edit: 1 }] }));
    expect(again.status).toBe('saved');
    expect(rock.value(COUNTDOWN, 'AUDIO')).toBe('a');
  });

  it('moves a row again after another person moved it back', async () => {
    const above = order()[order().indexOf(MESSAGE) - 1];
    const move = { itemId: MESSAGE, afterItemId: MEDLEY };
    const first = draft({ moves: [move] });
    await save(first);
    signIn(ben);
    await save(draft({ saveKey: 'draft-ben', moves: [{ itemId: MESSAGE, afterItemId: above }] }));
    signIn(ada);
    expect(order()).toEqual(first.baseOrder);

    const again = await save(draft({ moves: [{ ...move, edit: 1 }] }));
    expect(again.status).toBe('saved');
    expect(order()[order().indexOf(MEDLEY) + 1]).toBe(MESSAGE);
  });

  it('stores nothing twice when a change set again is sent again', async () => {
    await save(draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'a')] }));
    const request = draft({
      fields: [{ ...edit(COUNTDOWN, 'AUDIO', 'b'), edit: 1 }],
      moves: [{ itemId: MESSAGE, afterItemId: MEDLEY, edit: 1 }],
    });
    await save(request);
    const [writes, recorded] = [rock.writes().length, versions.length];

    expect((await save(request)).status).toBe('saved');
    expect(rock.writes()).toHaveLength(writes);
    expect(versions).toHaveLength(recorded);

    // It stays done: what another person sets afterwards is left as theirs.
    await benSaves(COUNTDOWN, 'AUDIO', 'theirs');
    expect((await save(request)).status).toBe('saved');
    expect(rock.value(COUNTDOWN, 'AUDIO')).toBe('theirs');
  });

  it("does not take another person's newer value for its own change, to undo or to apply", async () => {
    const request = draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'mine'), edit(FAST_SONGS, 'AUDIO', 'also mine')] });
    // Stored, and the answer never reached the person.
    await save(request);
    await benSaves(COUNTDOWN, 'AUDIO', 'theirs');

    const again = await save(request);
    expect(again.status).toBe('saved');
    expect(rock.value(COUNTDOWN, 'AUDIO')).toBe('theirs');
    // A change named here is one the person can undo, which would write over theirs.
    expect(again.changes).toEqual([expect.objectContaining({ kind: 'field', itemId: FAST_SONGS, field: 'AUDIO', after: 'also mine' })]);
  });

  it("makes a deleted row again with its link to the day's other services", async () => {
    rock.set(MESSAGE, 'SIBLINGKEY', 'sib-message');
    const [gone] = (await save(draft({ deletes: [removal(MESSAGE)] }))).changes;
    expect(gone.restore.attributeValues.SIBLINGKEY).toBe('sib-message');

    const back = await save(draft({ saveKey: 'draft-2', newRows: [newRow('n1', EXTRAS, 'Message', { attributeValues: { SIBLINGKEY: 'sib-message' } })] }));
    expect(rock.value(back.newIds.n1, 'SIBLINGKEY')).toBe('sib-message');
  });

  it("does not take another person's newer section time for its own change either", async () => {
    const group = { groupId: 'g1', fields: [sectionCell(SLOW_SONGS, 'length:20', 'length:25')] };
    const request = draft({ groups: [group] });
    expect((await save(request)).changes).toEqual([expect.objectContaining({ itemId: SLOW_SONGS, field: 'SECTION', after: 'length:25' })]);
    await benSaves(SLOW_SONGS, 'SECTION', 'length:40');

    const again = await save(request);
    expect(again.status).toBe('saved');
    expect(rock.value(SLOW_SONGS, 'SECTION')).toBe('length:40');
    expect(again.changes).toEqual([]);
  });

  it('asks about a value typed into an empty cell of a new row an earlier send already made', async () => {
    await save(draft({ newRows: [newRow('n1', COUNTDOWN)] }));
    const again = await save(draft({ newRows: [newRow('n1', COUNTDOWN, 'Prayer', { attributeValues: { AUDIO: 'Bring chairs' } })] }));
    expect(again.status).toBe('review');
    expect(again.conflicts).toEqual([expect.objectContaining({ kind: 'value', field: 'AUDIO', yours: 'Bring chairs', theirs: '' })]);
  });

  it('asks about a change to a heading an earlier send already made, and takes the pick', async () => {
    const group = heading('g1', null, EXTRAS);
    const first = await save(draft({ groups: [group] }));
    const made = first.newIds.g1;

    const again = await save(draft({ groups: [{ ...group, insert: { ...group.insert, title: 'Worship' } }] }));
    expect(again.status).toBe('review');
    expect(again.newIds.g1).toBe(made);
    expect(again.conflicts).toEqual([
      expect.objectContaining({ kind: 'value', target: { kind: 'row', clientId: 'g1' }, itemId: made, field: 'ACTIVITYTITLE', yours: 'Worship', theirs: 'Response' }),
    ]);

    const picked = await save(draft({ fields: [{ itemId: made, field: 'ACTIVITYTITLE', baseValue: 'Response', value: 'Worship' }] }));
    expect(picked.status).toBe('saved');
    expect(rock.value(made, 'ACTIVITYTITLE')).toBe('Worship');
  });

  it('asks about a value emptied on a new row an earlier send already made', async () => {
    const filled = newRow('n1', COUNTDOWN, 'Prayer', { attributeValues: { AUDIO: 'Mics on', PLATFORM: 'Jo Leader' } });
    await save(draft({ newRows: [filled] }));
    const again = await save(draft({ newRows: [newRow('n1', COUNTDOWN, 'Prayer', { attributeValues: { AUDIO: '' } })] }));
    expect(again.status).toBe('review');
    // PLATFORM is stored and not named by this request: it is left alone.
    expect(again.conflicts).toEqual([expect.objectContaining({ kind: 'value', field: 'AUDIO', yours: '', theirs: 'Mics on' })]);
  });

  it('keeps one draft apart from another on the same cell and the same client id', async () => {
    const first = await save(draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'a')], newRows: [newRow('n1', COUNTDOWN)] }));
    const second = await save(draft({ saveKey: 'draft-2', fields: [edit(COUNTDOWN, 'AUDIO', 'b')], newRows: [newRow('n1', COUNTDOWN, 'Offering')] }));
    expect(second.status).toBe('saved');
    expect(second.newIds.n1).not.toBe(first.newIds.n1);
    expect(rock.value(COUNTDOWN, 'AUDIO')).toBe('b');
    expect(titles()).toEqual(expect.arrayContaining(['Prayer', 'Offering']));
  });

  it('asks about a row it made that was deleted before the resend, rather than making it again', async () => {
    const input = draft({ newRows: [newRow('n1', 'g1')], groups: [heading('g1', MESSAGE, EXTRAS)] });
    refusePlacing((key) => key.includes(':sc-'));
    expect((await save(input)).status).toBe('partial');
    rock.items.delete(rowId('Prayer')!);
    heal();
    rock.requests.length = 0;
    const again = await save(input);
    expect(again.status).toBe('review');
    expect(again.conflicts).toEqual([expect.objectContaining({ kind: 'deleted', target: { kind: 'row', clientId: 'n1' } })]);
    expect(rock.writes()).toEqual([]);
    expect(titles()).not.toContain('Prayer');
  });

  it('asks about a heading it made that was deleted before the resend, rather than making it again', async () => {
    const input = draft({ groups: [heading('g1', null, COUNTDOWN)] });
    refusePlacing((key) => key.includes(':sc-'));
    expect((await save(input)).status).toBe('partial');
    rock.items.delete(rowId('Response')!);
    heal();
    rock.requests.length = 0;
    const again = await save(input);
    expect(again.status).toBe('review');
    expect(again.conflicts).toEqual([expect.objectContaining({ kind: 'deleted', target: { kind: 'group', groupId: 'g1' } })]);
    expect(rock.writes()).toEqual([]);
  });

  it('leaves a stored new row someone has renamed since, and sends the rest', async () => {
    const value = rock.values.find((v) => v.EntityId === MEDLEY && v.AttributeId === 8432)!.Id;
    heal({ refuse: (_method, url) => url === `/AttributeValues/${value}` });
    const input = draft({ fields: [edit(MEDLEY, 'DURATION', '8')], newRows: [newRow('n1', COUNTDOWN)] });
    const first = await save(input);
    expect(first.status).toBe('partial');
    rock.set(first.newIds.n1, 'ACTIVITYTITLE', 'Renamed by another');
    heal();
    const again = await save(input);
    expect(again.status).toBe('saved');
    expect(rock.value(MEDLEY, 'DURATION')).toBe('8');
    expect(rock.value(first.newIds.n1, 'ACTIVITYTITLE')).toBe('Renamed by another');
  });
});

describe('a row to go under is gone', () => {
  it('goes under the nearest row above it that is left', async () => {
    const input = draft({ moves: [{ itemId: MESSAGE, afterItemId: MEDLEY }], newRows: [newRow('n1', SLOW_ONE)] });
    rock.items.delete(MEDLEY);
    rock.items.delete(SLOW_ONE);
    expect((await save(input)).status).toBe('saved');
    expect(titles()).toEqual(['Countdown', 'Fast Songs', 'Message', 'The Joy', 'Slow Songs', 'Prayer', 'Extras']);
  });

  it('keeps the draft order when two rows fall back to the same row', async () => {
    const input = draft({ moves: [{ itemId: MESSAGE, afterItemId: COUNTDOWN }, { itemId: SLOW_ONE, afterItemId: FAST_SONGS }] });
    rock.items.delete(FAST_SONGS);
    expect((await save(input)).status).toBe('saved');
    expect(titles().slice(0, 3)).toEqual(['Countdown', 'Message', 'Slow one']);
  });

  it('does not send a row to the top when the row it follows was one this draft made, since deleted', async () => {
    const input = draft({ newRows: [newRow('n1', COUNTDOWN)], moves: [{ itemId: JOY, afterItemId: 'n1' }] });
    let made = false;
    heal({
      after: (method, url) => {
        if (method === 'POST' && url === '/ContentChannelItems') made = true;
      },
      refuse: (method, url, body) => made && url === `/ContentChannelItems/${JOY}` && isOrderWrite(method, body),
    });
    const first = await save(input);
    expect(states(first)).toEqual(['stored', 'not-stored']);
    rock.items.delete(first.newIds.n1);
    heal();
    expect((await save(input)).status).toBe('saved');
    expect(titles().slice(0, 2)).toEqual(['Countdown', 'The Joy']);
  });

  it('asks about a moved row that another person deleted, and writes nothing', async () => {
    const input = draft({ moves: [{ itemId: MESSAGE, afterItemId: COUNTDOWN }] });
    signIn(ben);
    expect((await deleteActivity({ channelId: SERVICE, itemId: MESSAGE })).status).toBe('saved');
    signIn(ada);
    rock.requests.length = 0;
    const result = await save(input);
    expect(result.conflicts).toEqual([expect.objectContaining({ kind: 'deleted', itemId: MESSAGE, by: byBen })]);
    expect(rock.writes()).toEqual([]);
  });

  it('does not read a row another person added or moved as a move of this one', async () => {
    const input = draft({ moves: [{ itemId: SLOW_ONE, afterItemId: COUNTDOWN }] });
    rock.items.set(9000, { Id: 9000, ContentChannelId: SERVICE, ContentChannelTypeId: 13, Title: 'Added by another', Order: 6 });
    signIn(ben);
    await moveActivity({ channelId: SERVICE, itemId: MESSAGE, direction: 'up' });
    signIn(ada);
    expect((await save(input)).status).toBe('saved');
    expect(titles().slice(0, 2)).toEqual(['Countdown', 'Slow one']);
  });

  it('puts a row moved to the top under a hidden roster row', async () => {
    rock.items.set(9001, { Id: 9001, ContentChannelId: SERVICE, ContentChannelTypeId: 13, Title: 'Roster: MC', Order: 0 });
    const input = draft({ baseOrder: order().filter((one) => one !== 9001), moves: [{ itemId: MESSAGE, afterItemId: null }] });
    expect((await save(input)).status).toBe('saved');
    expect(titles().slice(0, 3)).toEqual(['Roster: MC', 'Message', 'Countdown']);
  });
});

describe('set times', () => {
  it('lets an older section time be put back, as saveField does', async () => {
    const result = await save(draft({ fields: [{ ...edit(FAST_SONGS, 'SECTION', 'end:5'), restoring: true }] }));
    expect(result.status).toBe('saved');
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('end:5');
  });

  it('judges a set time on what Rock holds, not on a cell this Save does not change', async () => {
    const input = draft({
      fields: [{ itemId: COUNTDOWN, field: 'DURATION', baseValue: '10', value: '10' }],
      groups: [{ groupId: 'g1', fields: [sectionCell(FAST_SONGS, 'end:75', 'end:20')] }],
    });
    rock.set(COUNTDOWN, 'DURATION', '30');
    expect(await saveDraft(input)).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(rock.writes()).toEqual([]);
  });

  it('judges a set time with a row whose anchor is gone where it will really be', async () => {
    const input = draft({
      moves: [{ itemId: MESSAGE, afterItemId: SLOW_ONE }],
      groups: [{ groupId: 'g1', fields: [sectionCell(FAST_SONGS, 'end:75', 'end:20')] }],
    });
    rock.items.delete(SLOW_ONE);
    expect((await save(input)).status).toBe('saved');
  });
});

describe('time', () => {
  it('starts no write for a new row once time is up, and leaves it for the next Save', async () => {
    const after = timeRunsOut((method, url) => method === 'POST' && url === '/ContentChannelItems');
    const input = draft({ newRows: [newRow('n1', MESSAGE, 'Prayer', { attributeValues: { AUDIO: 'x', PLATFORM: 'Jo' } })] });
    const result = await save(input);
    expect(after()).toEqual([]);
    expect(states(result)).toEqual(['not-stored']);
    expect(result.items[0].error).toMatch(/ran out of time/);
    expect(result.newIds).toEqual({});
    heal();
    jest.mocked(Date.now).mockRestore();
    expect((await save(input)).status).toBe('saved');
    expect(titles().filter((title) => title === 'Prayer')).toHaveLength(1);
  });

  it('starts no further change of a group once time is up, and puts back what it wrote', async () => {
    const first = rock.values.find((v) => v.EntityId === FAST_SONGS && v.AttributeId === 7050)!.Id;
    const after = timeRunsOut((method, url) => method === 'PATCH' && url === `/AttributeValues/${first}`);
    const result = await save(
      draft({ groups: [{ groupId: 'g1', fields: [sectionCell(FAST_SONGS, 'end:75', 'end:80'), sectionCell(SLOW_SONGS, 'length:20', 'length:25')] }] }),
    );
    expect(after()!.map((write) => write.body?.Value)).toEqual(['end:75']);
    expect(states(result)).toEqual(['not-stored']);
    expect(rock.value(SLOW_SONGS, 'SECTION')).toBe('length:20');
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('end:75');
  });

  it('starts no further change of a move once time is up', async () => {
    const after = timeRunsOut((method, _url, body) => isOrderWrite(method, body));
    const result = await save(draft({ moves: [{ itemId: MESSAGE, afterItemId: null }] }));
    expect(states(result)).toEqual(['not-stored']);
    // The rows already sent for together finish; the moved row itself is not written.
    expect(after()!.filter((write) => write.url === `/ContentChannelItems/${MESSAGE}`)).toEqual([]);
  });
});

describe('two at once', () => {
  it.each([
    ['a cell it changes', COUNTDOWN, 'AUDIO', { fields: [{ itemId: COUNTDOWN, field: 'AUDIO', baseValue: '', value: 'x' }] }],
    ['a cell of a row it deletes', MESSAGE, 'PLATFORM', { deletes: [{ itemId: MESSAGE, baseFields: {} }] }],
  ])('writes nothing while another save holds %s', async (_name, itemId, field, changes) => {
    const release = await acquireFieldLock(SERVICE, itemId, field);
    try {
      const result = await saveDraft(draft(changes));
      expect(result).toMatchObject({ status: 'failed', error: 'This field is being saved. Please try again.' });
      expect(rock.writes()).toEqual([]);
    } finally {
      await release!();
    }
  });

  it('makes one row and one version from the same request sent twice at once', async () => {
    const input = draft({ newRows: [newRow('n1', COUNTDOWN)] });
    await Promise.all([saveDraft(input), saveDraft(input)]);
    expect(titles().filter((title) => title === 'Prayer')).toHaveLength(1);
    expect(versions).toHaveLength(1);
  });
});

describe('who and when', () => {
  it('names who deleted a row changed here', async () => {
    const input = draft({ fields: [edit(MEDLEY, 'AUDIO', 'x')] });
    signIn(ben);
    await deleteActivity({ channelId: SERVICE, itemId: MEDLEY });
    signIn(ada);
    expect((await save(input)).conflicts).toEqual([expect.objectContaining({ kind: 'deleted', by: byBen })]);
  });

  it('names no one for a value changed outside the app', async () => {
    const input = draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'mine')] });
    await benSaves(COUNTDOWN, 'AUDIO', 'his');
    rock.set(COUNTDOWN, 'AUDIO', 'from the classic editor');
    expect((await save(input)).conflicts).toEqual([expect.objectContaining({ theirs: 'from the classic editor', by: null })]);
  });
});

describe('a section group and another person', () => {
  const removalGroup = () => ({ fields: [edit(COUNTDOWN, 'AUDIO', 'x')], groups: [{ groupId: 'g1', fields: [], remove: removal(SLOW_SONGS) }] });

  it('writes nothing when a time it sets was changed by another', async () => {
    const input = draft({
      fields: [edit(COUNTDOWN, 'AUDIO', 'x')],
      groups: [{ groupId: 'g1', fields: [sectionCell(FAST_SONGS, 'end:75', 'end:80')] }],
    });
    await benSaves(FAST_SONGS, 'SECTION', 'end:90');
    rock.requests.length = 0;
    const result = await save(input);
    expect(result.conflicts).toEqual([
      expect.objectContaining({ kind: 'value', field: 'SECTION', yours: 'end:80', theirs: 'end:90', by: byBen }),
    ]);
    expect(rock.writes()).toEqual([]);
  });

  it('writes nothing when a heading it removes was changed by another', async () => {
    const input = draft(removalGroup());
    await benSaves(SLOW_SONGS, 'AUDIO', 'his note');
    rock.requests.length = 0;
    const result = await save(input);
    expect(result.conflicts).toEqual([
      expect.objectContaining({ kind: 'changed', itemId: SLOW_SONGS, changes: [{ field: 'AUDIO', base: '', theirs: 'his note' }], by: byBen }),
    ]);
    expect(rock.writes()).toEqual([]);
  });

  it.each([
    ['holds notes', () => rock.set(SLOW_SONGS, 'AUDIO', 'kept'), /people, notes or a song/],
    ['is not a section', () => rock.set(SLOW_SONGS, 'SECTION', ''), /Only a section/],
  ])('refuses to remove a heading that %s', async (_name, arrange, error) => {
    arrange();
    const result = await saveDraft(draft(removalGroup()));
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(error);
    expect(rock.writes()).toEqual([]);
  });

  it('refuses a section value that was never in Rock, before any write', async () => {
    const result = await saveDraft(
      draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'x')], groups: [{ groupId: 'g1', fields: [sectionCell(FAST_SONGS, 'end:75', 'bogus')] }] }),
    );
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(rock.writes()).toEqual([]);
  });
});

describe('a refusal part way', () => {
  it('says the version is not recorded when the store refuses it, also with a row still out of place', async () => {
    let made = false;
    heal({
      after: (method, url, body) => {
        if (method === 'POST' && url === '/ContentChannelItems' && body.ForeignKey.includes(':sd-')) made = true;
      },
      refuse: (method, url, body) => url === 'store' && method === 'POST' || (made && isOrderWrite(method, body)),
    });
    // Its only entries are for rows made but not yet in place, so nothing is marked done by them.
    const result = await save(draft({ newRows: [newRow('n1', 'g1')], groups: [heading('g1', null, COUNTDOWN)] }));
    expect(result.history).toEqual({ recorded: false, reason: 'error' });
    expect(versions).toEqual([]);
  });

  it('does not store a row under a new row that was refused', async () => {
    heal({ refuse: (method, url) => method === 'POST' && url === '/ContentChannelItems' });
    const result = await save(draft({ newRows: [newRow('n1', COUNTDOWN), newRow('n2', 'n1', 'Offering')] }));
    expect(states(result)).toEqual(['not-stored', 'not-stored']);
    expect(result.items[1].error).toMatch(/row above it/);
    expect(versions).toEqual([]);
  });

  it('lists a refused delete as not stored', async () => {
    heal({ refuse: (method) => method === 'DELETE' });
    const result = await save(draft({ fields: [edit(COUNTDOWN, 'AUDIO', 'x')], deletes: [removal(MESSAGE)] }));
    expect(states(result)).toEqual(['stored', 'not-stored']);
    expect(rock.items.has(MESSAGE)).toBe(true);
    expect(entries().map((entry) => entry.item_id)).toEqual([COUNTDOWN]);
  });

  const conversion = () => ({
    groups: [
      { groupId: 'g1', fields: [sectionCell(FAST_SONGS, 'end:75', 'end:80')], remove: removal(SLOW_SONGS) },
    ],
  });

  it('puts a group back when the heading it removes cannot be deleted', async () => {
    heal({ refuse: (method) => method === 'DELETE' });
    const result = await save(draft(conversion()));
    expect(states(result)).toEqual(['not-stored']);
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('end:75');
    expect(versions).toEqual([]);
  });

  it('says a group is not confirmed when it cannot be told whether its heading went', async () => {
    let refused = false;
    heal({
      refuse: (method, url) => {
        if (method === 'DELETE') refused = true;
        return refused && (method === 'DELETE' || url === '/ContentChannelItems');
      },
    });
    const result = await saveDraft(draft(conversion()));
    expect(states(result)).toEqual(['not-confirmed']);
  });

  it('leaves no heading behind when a group that makes one is refused', async () => {
    heal({ refuse: (method, url) => method === 'POST' && url === '/ContentChannelItems' });
    const result = await save(
      draft({ groups: [{ ...heading('g1', MESSAGE, EXTRAS), fields: [sectionCell(FAST_SONGS, 'end:75', 'end:80')] }] }),
    );
    expect(states(result)).toEqual(['not-stored']);
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('end:75');
    expect(titles()).not.toContain('Response');
    expect(versions).toEqual([]);
  });
});

describe('what is refused before any write', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  it.each([
    ['too many cells', { fields: rows(1001).map((itemId) => ({ itemId, field: 'AUDIO', baseValue: '', value: 'x' })) }],
    ['too many new rows', { newRows: rows(101).map((i) => ({ clientId: `n${i}`, afterItemId: i === 1 ? null : `n${i - 1}`, title: 'x', durationMinutes: 1 })) }],
    ['too many deletes', { deletes: rows(201).map((itemId) => ({ itemId, baseFields: {} })) }],
    ['too many groups', { groups: rows(21).map((i) => ({ groupId: `g${i}`, fields: [sectionCell(i, '', 'none')] })) }],
    ['too long an order', { baseOrder: rows(5001), moves: [{ itemId: 1, afterItemId: null }] }],
    ['a row removed twice', { deletes: [{ itemId: 1, baseFields: {} }, { itemId: 1, baseFields: {} }] }],
    ['a client id used twice', { newRows: [newRow('n1', null), newRow('n1', 2001)] }],
    ['two rows each under the other', { newRows: [newRow('a', 'b'), newRow('b', 'a')] }],
    ['one cell under two of its names', { fields: ['title', 'ACTIVITYTITLE'].map((field) => ({ itemId: 2001, field, baseValue: 'Countdown', value: 'x' })) }],
  ])('refuses %s', async (_name, changes) => {
    expect(await saveDraft(draft(changes))).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(rock.writes()).toEqual([]);
  });

  it.each([
    ['moves', { moves: [{ itemId: 3001, afterItemId: null }] }],
    ['deletes', { deletes: [{ itemId: 3001, baseFields: {} }] }],
    ['removes as a section', { groups: [{ groupId: 'g1', fields: [], remove: { itemId: 3001, baseFields: {} } }] }],
  ])('refuses a row of another runsheet that it %s', async (_name, changes) => {
    rock.seed(30, 'MNL Other // August 16, 2026 // 1PM');
    expect(await saveDraft(draft(changes))).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(rock.writes()).toEqual([]);
  });

  it('refuses a song for a new row on a runsheet with no song field', async () => {
    rock.attributes = rock.attributes.filter((attribute) => attribute.Key !== 'SONGITEMID');
    const result = await saveDraft(draft({ newRows: [newRow('n1', null, 'Song', { songItemId: 555 })] }));
    expect(result).toMatchObject({ status: 'failed', target: { kind: 'row', clientId: 'n1' } });
    expect(rock.writes()).toEqual([]);
  });
});

describe('moves past others and a removed heading', () => {
  it('leaves exactly what the draft shows', async () => {
    const result = await save(draft(reorderDraft()));
    expect(result.status).toBe('saved');
    const doors = result.newIds.n1;
    expect(order()).toEqual([doors, MESSAGE, EXTRAS, FAST_SONGS, MEDLEY, JOY, SLOW_ONE, COUNTDOWN]);
    expect(rock.items.has(id(5))).toBe(false);
    expect(rock.value(doors, 'DURATION')).toBe('6.250000');
    expect(rock.value(FAST_SONGS, 'SECTION')).toBe('end:90');
    expect(rock.value(MEDLEY, 'PLATFORM')).toBe('Sam Singer');
    expect(rock.value(MEDLEY, 'SONGITEMID')).toBe('555');
    expect(rock.value(JOY, 'ACTIVITYTITLE')).toBe('<p>The <strong>Joy</strong></p>');
    expect(rock.items.get(JOY)!.Title).toBe('The Joy');
    expect(summaries()).toEqual(
      expect.arrayContaining(['Added activity "Doors"', 'Removed section "Slow Songs"', 'Moved "Message" up', 'Moved "Extras" up', 'Moved "Countdown" down']),
    );
    expect(versions).toHaveLength(1);
  });
});
