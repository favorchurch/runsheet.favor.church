import { matchApplyRows } from '@/lib/v3/apply/match';
import { changesFor, chunkChanges, createChangeList, toApplyChange, type SavedValue } from '../list';
import { snapshotOf } from '../fixtures/data';

const edit = (over: Partial<SavedValue> = {}): SavedValue => ({ itemId: 1, field: 'LIGHTING', kind: 'richText', before: 'Red', after: 'Blue', title: 'Fast Songs', ...over });
const rename = (before: string, after: string, itemId = 1): SavedValue => ({ itemId, field: 'ACTIVITYTITLE', kind: 'title', before, after, title: before });
const only = (list: ReturnType<typeof createChangeList>) => list.rows().map((row) => [row.key, row.before, row.after]);

describe('the list of one visit', () => {
  it('holds a field saved twice as one change, from the first old value to the last new one', () => {
    const list = createChangeList();
    list.saved(edit());
    list.saved(edit({ before: 'Blue', after: 'Green' }));
    expect(only(list)).toEqual([['1:LIGHTING', 'Red', 'Green']]);
  });

  it('takes a value off when it is put back, by the stored values not the markup', () => {
    const list = createChangeList();
    list.saved(edit({ before: '<p>Red</p>' }));
    list.saved(edit({ before: 'Blue', after: '<p>Red</p>' }));
    expect(list.rows()).toEqual([]);
  });

  it('does not count a number written another way as a change', () => {
    const list = createChangeList();
    list.saved(edit({ field: 'DURATION', kind: 'duration', before: '45', after: '50' }));
    list.saved(edit({ field: 'DURATION', kind: 'duration', before: '50', after: '045' }));
    expect(list.rows()).toEqual([]);
  });

  it('gives way to the delete of the same activity, under the name the other services know', () => {
    const list = createChangeList();
    list.saved(edit());
    list.saved(rename('MC2', 'MC2 and Offering'));
    list.deleted(1, snapshotOf('MC2 and Offering'), 'unused');
    expect(list.rows()).toHaveLength(1);
    expect(toApplyChange(list.rows()[0], 2)).toEqual({ id: '1:', kind: 'delete', itemId: 1, title: 'MC2' });
  });

  it('names a delete by the new title for a service that already took the rename', () => {
    const list = createChangeList();
    list.saved(rename('MC2', 'MC2 and Offering'));
    // A part failure elsewhere: service 2 has the rename, service 3 does not.
    list.applied(list.rows(), new Map([['1:ACTIVITYTITLE', new Set([3])]]), [2, 3], new Map([['1:ACTIVITYTITLE', new Set([2])]]));
    list.deleted(1, snapshotOf('MC2 and Offering'), 'unused');
    expect(toApplyChange(list.rows()[0], 2)).toMatchObject({ title: 'MC2 and Offering' });
    expect(toApplyChange(list.rows()[0], 3)).toMatchObject({ title: 'MC2' });
  });

  it('sends the sibling key of the deleted activity', () => {
    const list = createChangeList();
    list.deleted(1, { ...snapshotOf('Sermon'), attributeValues: { SIBLINGKEY: 'abc' } }, '');
    expect(toApplyChange(list.rows()[0], 2)).toMatchObject({ siblingKey: 'abc' });
  });

  it('takes an undone delete off, and brings back what was saved on the activity under its new id', () => {
    const list = createChangeList();
    const snapshot = snapshotOf('Fast Songs');
    list.saved(edit());
    list.deleted(1, snapshot, '');
    list.restored(snapshot, 90);
    expect(only(list)).toEqual([['90:LIGHTING', 'Red', 'Blue']]);
  });

  it('leaves no delete listed when a restore may have gone through, and keeps the edits if it then does', () => {
    const list = createChangeList();
    const snapshot = snapshotOf('Fast Songs');
    list.saved(edit());
    list.deleted(1, snapshot, '');
    list.restoreUnsure(snapshot);
    expect(list.rows()).toEqual([]);
    list.restored(snapshot, 90);
    expect(only(list)).toEqual([['90:LIGHTING', 'Red', 'Blue']]);
  });

  it('brings nothing back when the delete was dismissed or applied before it was undone', () => {
    const dismissed = createChangeList();
    const one = snapshotOf('Fast Songs');
    dismissed.saved(edit());
    dismissed.deleted(1, one, '');
    dismissed.clear();
    dismissed.restored(one, 90);
    expect(dismissed.rows()).toEqual([]);

    const applied = createChangeList();
    const two = snapshotOf('Fast Songs');
    applied.saved(edit());
    applied.deleted(1, two, '');
    applied.applied(applied.rows(), new Map(), [2]);
    applied.restored(two, 90);
    expect(applied.rows()).toEqual([]);
  });

  it('does not list an added activity or edits to it, but counts it until its delete', () => {
    const list = createChangeList();
    list.made(5);
    list.saved(edit({ itemId: 5 }));
    expect(list.rows()).toEqual([]);
    expect(list.addedCount()).toBe(1);
    const snapshot = snapshotOf('New');
    list.deleted(5, snapshot, '');
    expect([list.rows().length, list.addedCount()]).toEqual([0, 0]);
    list.restored(snapshot, 6);
    list.saved(edit({ itemId: 6 }));
    expect([list.rows().length, list.addedCount()]).toEqual([0, 1]);
  });

  it('starts the next list empty after a dismiss, with added activities still not listed', () => {
    const list = createChangeList();
    list.made(5);
    list.saved(edit());
    list.clear();
    expect([list.rows().length, list.addedCount()]).toEqual([0, 0]);
    list.saved(edit({ itemId: 5 }));
    expect([list.rows().length, list.addedCount()]).toEqual([0, 1]);
  });

  it('keeps only what is left after an apply, per change and per service', () => {
    const list = createChangeList();
    list.saved(edit());
    list.saved(edit({ field: 'AUDIO', before: 'a', after: 'b' }));
    list.saved(edit({ itemId: 2 }));
    list.applied(list.rows(), new Map([['1:LIGHTING', new Set([3])], ['2:LIGHTING', new Set([2, 3])]]), [2, 3]);
    expect(list.rows().map((row) => [row.key, [...row.done]])).toEqual([
      ['1:LIGHTING', [2]],
      ['2:LIGHTING', []],
    ]);
  });

  it('keeps a value saved again since the sheet read it', () => {
    const list = createChangeList();
    list.saved(edit());
    const read = list.rows();
    list.saved(edit({ before: 'Blue', after: 'Green' }));
    list.applied(read, new Map(), [2]);
    expect(only(list)).toEqual([['1:LIGHTING', 'Red', 'Green']]);
  });

  /** A rename unticked and another change left: service 3 still has the activity as 'MC2'. */
  const renameLeftUnticked = () => {
    const list = createChangeList();
    list.saved(rename('MC2', 'Offering'));
    list.saved(edit({ title: 'Offering' }));
    list.applied(list.rows(), new Map([['1:LIGHTING', new Set([3])]]), [2, 3]);
    return list;
  };

  it('still finds the activity under its old name after an unticked rename leaves a part-failed list', () => {
    const list = renameLeftUnticked();
    expect(only(list)).toEqual([['1:LIGHTING', 'Red', 'Blue']]);
    const changes = changesFor(list.rows(), 3);
    expect(changes.map((change) => change.id)).toEqual(['1:LIGHTING', '1:ACTIVITYTITLE']);
    expect(matchApplyRows([{ id: 1, title: 'Offering' }], 3, [{ id: 30, title: 'MC2' }], changes).before.get(1)).toBe(30);
    expect(changesFor(list.rows(), 2)).toEqual([]);
  });

  it('starts a second rename, and names a delete, from the name the other services still hold', () => {
    const renamed = renameLeftUnticked();
    renamed.saved(rename('Offering', 'Giving'));
    expect(changesFor(renamed.rows(), 3).filter((change) => change.id === '1:ACTIVITYTITLE')).toEqual([
      { id: '1:ACTIVITYTITLE', kind: 'field', itemId: 1, field: 'ACTIVITYTITLE', before: 'MC2', after: 'Giving' },
    ]);

    const deleted = renameLeftUnticked();
    deleted.deleted(1, snapshotOf('Offering'), 'unused');
    expect(toApplyChange(deleted.rows()[0], 3)).toMatchObject({ kind: 'delete', title: 'MC2' });
  });

  it('cuts a long list into calls of 200 without splitting an activity', () => {
    const changes = Array.from({ length: 150 }, (_, item) => [
      { id: `${item}:A`, kind: 'field' as const, itemId: item, field: 'A', before: '', after: 'x' },
      { id: `${item}:B`, kind: 'field' as const, itemId: item, field: 'B', before: '', after: 'x' },
    ]).flat();
    const chunks = chunkChanges([...changes.filter((c) => c.field === 'A'), ...changes.filter((c) => c.field === 'B')]);
    expect(chunks.map((chunk) => chunk.length)).toEqual([200, 100]);
    for (const chunk of chunks) {
      for (const change of chunk) expect(chunk.filter((other) => other.itemId === change.itemId)).toHaveLength(2);
    }
  });
});
