import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import {
  configureStore,
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  seedRunsheets();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

import { saveField } from './saveField';

describe('saveField authorization', () => {
  it('gives a viewer an authorization error and writes nothing', async () => {
    mockSession.mockResolvedValue(viewerSession());

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>New</p>' });

    expect(result).toEqual({
      status: 'failed',
      reason: 'unauthorized',
      error: 'Unauthorized: Only runsheet editors can perform this action.',
    });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
  });

  it('denies an editor from another campus without revealing the runsheet or writing', async () => {
    mockSession.mockResolvedValue(editorSession('BNE'));

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>x</p>' });

    expect(result.status).toBe('failed');
    expect(result).toMatchObject({ reason: 'not-found' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('refuses an item from another runsheet without reading back or writing its value', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 50, field: 'AUDIO', baseValue: '', value: '<p>x</p>' });

    expect(result).toEqual({ status: 'failed', reason: 'invalid', error: 'One or more runsheet items are not part of this runsheet.' });
    expect(JSON.stringify(result)).not.toContain('BNE secret');
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(50, 'AUDIO')).toBe('<p>BNE secret</p>');
  });

  it('reports a deleted item as not found and does not recreate it', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 999, field: 'AUDIO', baseValue: '', value: '<p>x</p>' });

    expect(result).toMatchObject({ status: 'failed', reason: 'not-found' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    ['an unknown field', 'NOT_A_FIELD'],
    ['the hidden sibling key', 'SIBLINGKEY'],
    ['preacher notes', 'PreacherNotes'],
  ])('refuses %s', async (_label, field) => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field, baseValue: '', value: 'x' });
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });
});

describe('saveField concurrency', () => {
  it('writes when the base value matches Rock and returns the Rock read-back', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mics <strong>off</strong></p>' });

    expect(result).toEqual({
      status: 'saved',
      itemId: 1,
      field: 'AUDIO',
      value: '<p>Mics <strong>off</strong></p>',
      history: { recorded: false, reason: 'unconfigured' },
    });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics <strong>off</strong></p>');
    // Only the one field was written.
    expect(fakeRock.dataWrites()).toEqual([
      { method: 'PATCH', url: expect.stringMatching(/^\/AttributeValues\/\d+$/), body: { Value: '<p>Mics <strong>off</strong></p>' } },
    ]);
  });

  it('returns the read-back from Rock, not the submitted value', async () => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p><span style="color:#ff0000;">typed</span></p>');
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: red">typed</span></p>' });
      expect(result).toMatchObject({ status: 'saved', value: '<p><span style="color:#ff0000;">typed</span></p>' });
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('returns a conflict with their value and last editor, and does not write, when Rock changed', async () => {
    configureStore({
      changeLog: [
        {
          id: 9, channel_id: MNL_CHANNEL, revision: 4, entry_index: 0, actor_person_id: 777, actor_display_name: 'Bea Other',
          changed_at: '2026-08-16T00:59:00.000Z', item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Theirs</p>', summary: 'x',
        },
      ],
    });
    fakeRock.setValue(1, 'AUDIO', '<p>Theirs</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

    expect(result).toEqual({
      status: 'conflict',
      itemId: 1,
      field: 'AUDIO',
      theirs: '<p>Theirs</p>',
      by: { personId: 777, displayName: 'Bea Other', changedAt: '2026-08-16T00:59:00.000Z' },
    });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Theirs</p>');
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('does not name a V3 editor whose change is no longer what Rock holds', async () => {
    configureStore({
      changeLog: [
        {
          id: 9, channel_id: MNL_CHANNEL, revision: 4, entry_index: 0, actor_person_id: 777, actor_display_name: 'Bea Other',
          changed_at: '2026-08-16T00:59:00.000Z', item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Bea wrote this</p>', summary: 'x',
        },
      ],
    });
    // Changed since by someone outside V3 (the classic editor writes no change log).
    fakeRock.setValue(1, 'AUDIO', '<p>Classic editor text</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

    expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Classic editor text</p>', by: null });
  });

  it('returns a conflict with an unknown editor when the store is not configured', async () => {
    fakeRock.setValue(1, 'AUDIO', '<p>Theirs</p>');
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
    expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Theirs</p>', by: null });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('treats a stale empty base as a conflict when someone has since filled the field', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 3, field: 'AUDIO', baseValue: '<p>old</p>', value: '<p>Mine</p>' });
    expect(result).toMatchObject({ status: 'conflict', theirs: '' });
  });

  it('accepts a null base for a field that is still empty', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 3, field: 'AUDIO', baseValue: null, value: '<p>Fresh</p>' });
    expect(result).toMatchObject({ status: 'saved', value: '<p>Fresh</p>' });
    expect(fakeRock.value(3, 'AUDIO')).toBe('<p>Fresh</p>');
  });

  it('is saved without a write when someone else already made the same change', async () => {
    fakeRock.setValue(1, 'AUDIO', '<p>Same</p>');
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Same</p>' });
    expect(result).toMatchObject({ status: 'saved', value: '<p>Same</p>', history: { recorded: false, reason: 'unchanged' } });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('treats the same person chosen by both editors as already saved, not a conflict', async () => {
    const guid = '0b9c3f5e-0000-4000-8000-000000000001';
    fakeRock.setValue(2, 'PLATFORM', guid, 'Jane Doe');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: guid });

    expect(result).toMatchObject({ status: 'saved', value: 'Jane Doe', history: { recorded: false, reason: 'unchanged' } });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('reports a conflict, without writing, when Rock now holds a malformed duration', async () => {
    fakeRock.setValue(2, 'DURATION', 'abc');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'duration', baseValue: '0', value: '25' });

    expect(result).toEqual({ status: 'conflict', itemId: 2, field: 'DURATION', theirs: 'abc', by: null });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(2, 'DURATION')).toBe('abc');
  });

  it('reports a conflict, without writing, when Rock now holds a malformed song id where there was none', async () => {
    fakeRock.setValue(1, 'SONGITEMID', 'not-a-song');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'songItemId', baseValue: '', value: '12' });

    expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'SONGITEMID', theirs: 'not-a-song', by: null });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(1, 'SONGITEMID')).toBe('not-a-song');
  });

  it.each([
    ['a malformed duration', 2, 'duration', 'DURATION', 'abc', '0', '25'],
    ['a song id the loader read as 12', 1, 'songItemId', 'SONGITEMID', '12abc', '12', '42'],
  ])('resolves %s malformed at load: one conflict with the raw text, then a resend from it writes', async (_label, itemId, field, key, raw, loadedBase, value) => {
    fakeRock.setValue(itemId, key, raw);

    const first = await saveField({ channelId: MNL_CHANNEL, itemId, field, baseValue: loadedBase, value });
    expect(first).toEqual({ status: 'conflict', itemId, field: key, theirs: raw, by: null });
    expect(fakeRock.dataWrites()).toEqual([]);

    const resent = await saveField({ channelId: MNL_CHANNEL, itemId, field, baseValue: raw, value });
    expect(resent).toMatchObject({ status: 'saved', itemId, field: key, value });
    expect(fakeRock.value(itemId, key)).toBe(value);
  });

  it('compares durations as numbers and writes the DURATION attribute', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'duration', baseValue: '20.0', value: '25' });
    expect(result).toMatchObject({ status: 'saved', field: 'DURATION', value: '25' });
    expect(fakeRock.value(2, 'DURATION')).toBe('25');
  });

  it('saves the title to the rich attribute and the plain Rock title', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'title', baseValue: '<p>Welcome</p>', value: '<p>Welcome <em>home</em></p>' });
    expect(result).toMatchObject({ status: 'saved', field: 'ACTIVITYTITLE', value: '<p>Welcome <em>home</em></p>' });
    expect(fakeRock.items.get(1)?.Title).toBe('Welcome home');
  });

  it('matches a person base against the readable name Rock keeps beside an alias GUID', async () => {
    fakeRock.setValue(2, 'PLATFORM', '0b9c3f5e-0000-4000-8000-000000000001', 'Jo Leader');
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: 'Sam Host' });
    expect(result).toMatchObject({ status: 'saved', value: 'Sam Host' });
  });
});

describe('saveField when Rock normalises the value it stores', () => {
  function normaliseAudio() {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', String((body as any).Value).replace('<b>', '<strong>').replace('</b>', '</strong>'));
    };
    return () => {
      fakeRock.patch = originalPatch;
    };
  }

  it('returns and records the normalised read-back', async () => {
    const store = configureStore();
    const restore = normaliseAudio();
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' });
      expect(result).toMatchObject({ status: 'saved', value: '<p><strong>Off</strong></p>', history: { recorded: true } });
      expect(store.appended[0].p_entries[0]).toMatchObject({ after_value: '<p><strong>Off</strong></p>' });
    } finally {
      restore();
    }
  });

  it.each([
    ['with the store', true],
    ['without the store', false],
  ])('treats a retry of a save Rock already stored (re-encoded) as saved, %s, and writes nothing more', async (_label, withStore) => {
    const store = withStore ? configureStore() : null;
    const restore = normaliseAudio();
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' };
      await saveField(input);
      fakeRock.writes = [];

      const retry = await saveField(input);

      expect(retry).toEqual({
        status: 'saved',
        itemId: 1,
        field: 'AUDIO',
        value: '<p><strong>Off</strong></p>',
        history: { recorded: false, reason: 'unchanged' },
      });
      expect(fakeRock.dataWrites()).toEqual([]);
      if (store) expect(store.appended).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it('treats a retry as saved when Rock re-encoded an inline style', async () => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      // Rock rewrites the inline style (spacing, colour as hex, trailing semicolon).
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p><span style="color:#ff0000;">Off</span></p>');
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: red">Off</span></p>' };
      const first = await saveField(input);
      expect(first).toMatchObject({ status: 'saved', value: '<p><span style="color:#ff0000;">Off</span></p>', history: { recorded: true } });
      fakeRock.writes = [];

      const retry = await saveField(input);

      expect(retry).toEqual({
        status: 'saved',
        itemId: 1,
        field: 'AUDIO',
        value: '<p><span style="color:#ff0000;">Off</span></p>',
        history: { recorded: false, reason: 'unchanged' },
      });
      expect(fakeRock.dataWrites()).toEqual([]);
      expect(store.appended).toHaveLength(1);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it.each([
    ['bold', '<p><strong>Off</strong></p>'],
    ['a different colour', '<p><span style="color:#0000ff;">Off</span></p>'],
    ['italic in place of a colour', '<p><em>Off</em></p>'],
  ])('reports a conflict, recording nothing, when a competing edit with the same text but %s lands before the read-back', async (_label, theirs) => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', theirs);
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: red">Off</span></p>' });

      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs, by: null });
      expect(store.appended).toHaveLength(0);
      expect(fakeRock.value(1, 'AUDIO')).toBe(theirs);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('reports a conflict when a failed save finds a formatting-only competing edit in Rock', async () => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (!url.startsWith('/AttributeValues/')) return originalPatch(url, body);
      await originalPatch(url, body);
      fakeRock.setValue(1, 'AUDIO', '<p><strong>Off</strong></p>');
      throw new Error('Rock response lost');
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p><strong>Off</strong></p>', by: null });
      expect(store.appended).toHaveLength(0);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('reports a conflict for a stale base when Rock holds the same text with other formatting, even from the same person', async () => {
    const store = configureStore();
    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><strong>Off</strong></p>' });
    fakeRock.writes = [];

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><em>Off</em></p>' });

    expect(result).toMatchObject({ status: 'conflict', theirs: '<p><strong>Off</strong></p>', by: { personId: 505 } });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p><strong>Off</strong></p>');
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(store.appended).toHaveLength(1);
  });

  it('reports a re-encoding outside the known forms as a conflict rather than guessing it is this save', async () => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p><span style="color:#ffa500;">Off</span></p>');
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: orange">Off</span></p>' });
      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p><span style="color:#ffa500;">Off</span></p>', by: null });
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('reports a conflict, without writing again, when a competing V3 write lands between the write and the read-back', async () => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    let competed = false;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (!competed && url.startsWith('/AttributeValues/')) {
        competed = true;
        // Another editor's V3 save from the bulk/plan path lands right after ours.
        fakeRock.setValue(1, 'AUDIO', '<p>Competing V3 edit</p>');
      }
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

      expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Competing V3 edit</p>' });
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Competing V3 edit</p>');
      expect(fakeRock.dataWrites().filter((w) => w.url.startsWith('/AttributeValues/'))).toHaveLength(1);
      expect(store.appended).toHaveLength(0);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('still reports a conflict when the same person saves a different value from the same old base (two tabs)', async () => {
    configureStore();
    const restore = normaliseAudio();
    try {
      await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' });
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Something else</p>' });
      expect(result).toMatchObject({ status: 'conflict', theirs: '<p><strong>Off</strong></p>', by: { personId: 505 } });
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p><strong>Off</strong></p>');
    } finally {
      restore();
    }
  });

  it('still reports a conflict to another person editing from the same old base', async () => {
    configureStore();
    const restore = normaliseAudio();
    try {
      await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' });
      mockSession.mockResolvedValue({ ...editorSession('MNL'), personId: 808, personIds: [808], contact: { id: 808, fullName: 'Cy Second' } });

      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

      expect(result).toMatchObject({ status: 'conflict', theirs: '<p><strong>Off</strong></p>', by: { personId: 505, displayName: 'Ada Editor' } });
    } finally {
      restore();
    }
  });

  it('reports a conflict when the caller\'s save was later replaced outside V3', async () => {
    configureStore();
    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
    fakeRock.setValue(1, 'AUDIO', '<p>Classic editor</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

    expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Classic editor</p>', by: null });
  });
});

describe('saveField rich text', () => {
  it.each([
    ['a script tag', '<p>hi</p><script>alert(1)</script>'],
    ['an event handler', '<p onclick="alert(1)">hi</p>'],
    ['a javascript link', '<a href="javascript:alert(1)">x</a>'],
    ['an image', '<img src=x onerror=alert(1)>'],
  ])('rejects unsanitised rich text with %s and writes nothing', async (_label, value) => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value });
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('rejects an empty title', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'title', baseValue: '<p>Welcome</p>', value: '<p> </p>' });
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected', error: 'Title is required.' });
  });
});

describe('saveField change history', () => {
  it('records the change set through the V3 store after a write', async () => {
    const store = configureStore();

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

    expect(result).toMatchObject({ status: 'saved', history: { recorded: true, revision: 1 } });
    expect(store.appended).toHaveLength(1);
    expect(store.appended[0]).toMatchObject({
      p_channel_id: MNL_CHANNEL,
      p_actor_person_id: 505,
      p_actor_display_name: 'Ada Editor',
      p_entries: [{ item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Off</p>' }],
    });
  });

  it('keeps the Rock write when recording history fails', async () => {
    configureStore({ failAppend: true });

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

    expect(result).toMatchObject({ status: 'saved', value: '<p>Off</p>', history: { recorded: false, reason: 'error' } });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Off</p>');
  });

  it('records nothing for a conflict', async () => {
    const store = configureStore();
    fakeRock.setValue(1, 'AUDIO', '<p>Theirs</p>');
    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
    expect(store.appended).toHaveLength(0);
  });

  const attributeWrites = () => fakeRock.dataWrites().filter((w) => w.url.startsWith('/AttributeValues/'));
  const failAttributePatch = (options: { commit: boolean; competing?: string }) => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (!url.startsWith('/AttributeValues/')) return originalPatch(url, body);
      if (options.commit) await originalPatch(url, body);
      else fakeRock.writes.push({ method: 'PATCH', url, body });
      if (options.competing) fakeRock.setValue(1, 'AUDIO', options.competing);
      throw new Error('Rock response lost');
    };
    return () => {
      fakeRock.patch = originalPatch;
    };
  };

  it('reports and records a write Rock committed even when the save then fails', async () => {
    const store = configureStore();
    const restore = failAttributePatch({ commit: true });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'saved', itemId: 1, field: 'AUDIO', value: '<p>Off</p>', history: { recorded: true, revision: 1 } });
      expect(attributeWrites()).toHaveLength(1);
      expect(store.appended).toHaveLength(1);
      expect(store.appended[0].p_entries).toEqual([
        expect.objectContaining({ item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Off</p>' }),
      ]);
    } finally {
      restore();
    }
  });

  it('reports and records a write Rock committed when the write step then throws (a post-write lease check)', async () => {
    const store = configureStore();
    const bulk = jest.requireActual<typeof import('@/server-actions/rockBulkSaveRunsheetItems')>('@/server-actions/rockBulkSaveRunsheetItems');
    const real = bulk.rockBulkSaveRunsheetItems;
    const throwing = jest.spyOn(bulk, 'rockBulkSaveRunsheetItems').mockImplementationOnce(async (...args) => {
      await real(...args);
      throw new Error('Field lease lost after the write');
    });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(throwing).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ status: 'saved', itemId: 1, field: 'AUDIO', value: '<p>Off</p>', history: { recorded: true, revision: 1 } });
      expect(attributeWrites()).toHaveLength(1);
      expect(store.appended).toHaveLength(1);
    } finally {
      throwing.mockRestore();
    }
  });

  it('fails, recording nothing, when the write step throws before reaching Rock', async () => {
    const store = configureStore();
    const bulk = jest.requireActual<typeof import('@/server-actions/rockBulkSaveRunsheetItems')>('@/server-actions/rockBulkSaveRunsheetItems');
    const throwing = jest.spyOn(bulk, 'rockBulkSaveRunsheetItems').mockRejectedValueOnce(new Error('Field lease lost before the write'));
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
      expect(store.appended).toHaveLength(0);
    } finally {
      throwing.mockRestore();
    }
  });

  it('still fails, recording nothing, when the failed save did not reach Rock', async () => {
    const store = configureStore();
    const restore = failAttributePatch({ commit: false });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'failed', reason: 'rock-error', error: expect.any(String) });
      expect(attributeWrites()).toHaveLength(1);
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
      expect(store.appended).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('reports a conflict, recording nothing, when a failed save finds another editor\'s value in Rock', async () => {
    const store = configureStore();
    const restore = failAttributePatch({ commit: false, competing: '<p>Theirs</p>' });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p>Theirs</p>', by: null });
      expect(store.appended).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('rejects malformed input before touching Rock', async () => {
    const result = await saveField({ channelId: -1, itemId: 1, field: 'AUDIO', baseValue: '', value: '' });
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(mockSession).not.toHaveBeenCalled();
  });
});
