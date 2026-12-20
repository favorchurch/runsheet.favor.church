import { createFieldSync } from '../fieldSync';
import { clearUnsaved, loadUnsaved, saveUnsaved, siteStorage, unsavedFrom, unsavedKey } from '../unsavedStore';

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('unsaved edits kept in the browser', () => {
  it('keeps only what the server has not confirmed', () => {
    const sync = createFieldSync({ save: jest.fn(() => new Promise(() => undefined)), debounceMs: 500 });
    sync.edit(11, 'DURATION', '46', '45');
    sync.edit(12, 'ACTIVITYTITLE', 'Welcome', 'Welcome'); // unchanged: no entry
    expect(unsavedFrom(sync.getSnapshot())).toEqual([{ itemId: 11, field: 'DURATION', value: '46', base: '45' }]);
  });

  it('round-trips, clears when nothing is left, and ignores a stored value that is not ours', () => {
    const storage = memory();
    const key = unsavedKey(4021, 2291);
    saveUnsaved(storage, key, [{ itemId: 11, field: 'DURATION', value: '46', base: '45' }]);
    expect(loadUnsaved(storage, key)).toEqual([{ itemId: 11, field: 'DURATION', value: '46', base: '45' }]);
    saveUnsaved(storage, key, []);
    expect(storage.getItem(key)).toBeNull();
    storage.setItem(key, '{"not":"a list"}');
    expect(loadUnsaved(storage, key)).toEqual([]);
    storage.setItem(key, '[{"itemId":"x","field":1,"value":2,"base":null},{"itemId":3,"field":"A","value":"b","base":null},{"itemId":4,"field":"A","value":"b"}]');
    expect(loadUnsaved(storage, key)).toEqual([{ itemId: 3, field: 'A', value: 'b', base: null }]);
    storage.setItem(key, 'not json');
    expect(loadUnsaved(storage, key)).toEqual([]);
    clearUnsaved(storage, key);
    expect(storage.getItem(key)).toBeNull();
  });

  it('treats blocked site storage as none, and every helper copes with none', () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    expect(siteStorage(blocked)).toBeNull();
    const key = unsavedKey(1, 2);
    expect(loadUnsaved(null, key)).toEqual([]);
    expect(() => saveUnsaved(null, key, [{ itemId: 1, field: 'A', value: 'b', base: 'a' }])).not.toThrow();
    expect(() => clearUnsaved(null, key)).not.toThrow();
  });

  it('keeps edits per person and service', () => {
    expect(unsavedKey(1, 2)).not.toBe(unsavedKey(1, 3));
    expect(unsavedKey(1, 2)).not.toBe(unsavedKey(2, 2));
  });
});
