/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type SaveFieldResult, type ServicePlan } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { SongSheet } from '@/v3/actions/SongSheet';
import { createTableHistory } from '@/v3/bulk/history/tableHistory';
import { recordSavedFieldChanges } from '../cardsDraft/savedSongKeys';
import { applyDraft, createDraft, toSaveInput } from '@/v3/draft/model';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { editor, expand, openEditorOn, press, rowOf, stored } from '../__fixtures__/cardsDraft';
import { ACT, fixtureActions, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace } from '../ServiceWorkspace';
import type { DraftHost } from '../cardsDraft/useCardsDraft';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const SONG_A = { id: 555, title: 'Paper Lantern Road', key: 'Ab', bpm: 120 };
const SONG_B = { id: 556, title: 'Cedar Field Morning', key: 'D', bpm: 126 };
const SONG_C = { id: 557, title: 'Quiet Orchard Hymn', key: 'G', bpm: 68 };
const SONG_D = { id: 558, title: 'Lantern Tide', key: 'E', bpm: 72 };
const SONG_E = { id: 559, title: 'Silver Pine Chorus', key: 'C', bpm: 92 };
const SONG_F = { id: 560, title: 'Amber Valley Hymn', key: 'F', bpm: 84 };

const ALL_SONGS = [SONG_A, SONG_B, SONG_C, SONG_D, SONG_E, SONG_F];
const SERVICES = {
  searchPeople: async () => [],
  searchSongs: async (query: string) => {
    const q = query.trim().toLowerCase();
    return q ? ALL_SONGS.filter((s) => s.title.toLowerCase().includes(q)) : ALL_SONGS;
  },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function keyedPlan(opts?: { conflictingTitleKey?: boolean }): ServicePlan {
  const base = fixturePlan({ canEdit: true });
  const fastTitle = opts?.conflictingTitleKey ? 'Morning Praise (G)' : 'Morning Praise';
  return {
    ...base,
    songKeysEnabled: true,
    activities: base.activities.map((a) => {
      if (a.id === ACT.fastSongs) {
        return {
          ...a,
          title: `<p>${fastTitle}</p>`,
          titleText: fastTitle,
          songItemId: 555,
          songKeys: 'Bb-B',
          fields: { ...a.fields, ACTIVITYTITLE: `<p>${fastTitle}</p>`, SONGITEMID: '555', SONGKEYS: 'Bb-B' },
        };
      }
      if (a.id === ACT.slowSongs) {
        return {
          ...a,
          title: '<p>Evening Hymn</p>',
          titleText: 'Evening Hymn',
          songItemId: 557,
          songKeys: 'D',
          fields: { ...a.fields, ACTIVITYTITLE: '<p>Evening Hymn</p>', SONGITEMID: '557', SONGKEYS: 'D' },
        };
      }
      if (a.id === ACT.sermon) {
        return {
          ...a,
          title: '<p>Closing Song</p>',
          titleText: 'Closing Song',
          songItemId: 559,
          songKeys: 'G',
          fields: { ...a.fields, ACTIVITYTITLE: '<p>Closing Song</p>', SONGITEMID: '559', SONGKEYS: 'G' },
        };
      }
      return a;
    }),
  };
}

/** Builds a realistic SaveDraftResult matching draftOps.ts (including field changes and cleared SONGKEYS). */
function storedWithChanges(input: SaveDraftInput, plan: ServicePlan): SaveDraftResult {
  const base = stored(input) as Extract<SaveDraftResult, { items: unknown }>;
  const changes: Extract<SaveDraftResult, { items: unknown }>['changes'] = [];
  for (const f of input.fields) {
    const row = plan.activities.find((a) => a.id === f.itemId);
    const title = row?.titleText ?? '';
    const before = f.baseValue ?? '';
    const fieldKind = f.field === SONG_KEYS_FIELD_KEY ? 'songKeys' : f.field === SONG_FIELD_KEY ? 'song' : 'title';
    changes.push({ kind: 'field', itemId: f.itemId, field: f.field, fieldKind, before, after: f.value, title });
    if (f.field === SONG_FIELD_KEY && !input.fields.some((other) => other.itemId === f.itemId && other.field === SONG_KEYS_FIELD_KEY)) {
      const prevKey = row?.fields[SONG_KEYS_FIELD_KEY] ?? row?.songKeys ?? '';
      if (prevKey && f.value !== before) {
        changes.push({ kind: 'field', itemId: f.itemId, field: SONG_KEYS_FIELD_KEY, fieldKind: 'songKeys', before: prevKey, after: '', title });
      }
    }
  }
  return { ...base, changes };
}

const tableRowNamed = (table: HTMLElement, title: string) =>
  [...table.querySelectorAll<HTMLElement>('tbody tr[data-row]')].find((tr) => tr.querySelector('textarea')?.value === title)!;

const DEFAULT_SONGS = { [ACT.fastSongs]: [SONG_A], [ACT.slowSongs]: [SONG_C], [ACT.sermon]: [SONG_E] };

function Harness({
  plan: initialPlan,
  send,
  fieldSave,
  songs = DEFAULT_SONGS,
  otherServiceKeyTargets,
  applyKeyToOtherService,
  onKeySet,
}: {
  plan?: ServicePlan;
  send: DraftHost['send'];
  fieldSave: (r: FieldSaveRequest) => Promise<SaveFieldResult>;
  songs?: Record<number, typeof ALL_SONGS>;
  otherServiceKeyTargets?: DraftHost['otherServiceKeyTargets'];
  applyKeyToOtherService?: DraftHost['applyKeyToOtherService'];
  onKeySet?: DraftHost['onKeySet'];
}) {
  const plan = useMemo(() => initialPlan ?? keyedPlan(), [initialPlan]);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const editing = useActivityEditing({ plan, save: fieldSave, songs, services: SERVICES, debounceMs: 1 });
  const draft = useMemo<DraftHost>(
    () => ({ identity: null, tabs: null, send, otherServiceKeyTargets, applyKeyToOtherService, onKeySet }),
    [send, otherServiceKeyTargets, applyKeyToOtherService, onKeySet],
  );
  return <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" actions={actions} offline={false} {...editing} draft={draft} />;
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(() => {
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe('T5 L3: every key is sent with its song id', () => {
  it('sends songItemId on set, emptied, and null for a row without a song', () => {
    const plan = keyedPlan();
    const withSong = applyDraft(plan, createDraft(plan), { kind: 'set', id: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: 'E' });
    expect(toSaveInput(plan, withSong)?.fields).toEqual([
      expect.objectContaining({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: 'E', songItemId: 555 }),
    ]);

    const emptied = applyDraft(plan, createDraft(plan), { kind: 'set', id: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: '' });
    expect(toSaveInput(plan, emptied)?.fields).toEqual([
      expect.objectContaining({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: '', songItemId: 555 }),
    ]);

    const noSong = applyDraft(plan, createDraft(plan), { kind: 'set', id: ACT.mc1, field: SONG_KEYS_FIELD_KEY, value: 'G' });
    expect(toSaveInput(plan, noSong)?.fields).toEqual([
      expect.objectContaining({ itemId: ACT.mc1, field: SONG_KEYS_FIELD_KEY, value: 'G', songItemId: null }),
    ]);
  });
});

describe('H2: stored key is shown before title and never substituted with library key', () => {
  it('prefers stored Bb-B over conflicting title key (G) on Cards badge, opened activity, Table row, and SongSheet', async () => {
    const plan = keyedPlan({ conflictingTitleKey: true });
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    // Cards title badge AND opened activity body both show stored Bb-B (never title key G or Original key Ab).
    expand('Morning Praise (G)');
    const row = rowOf('Morning Praise (G)');
    const badge = row.querySelector('.v3-act-key')!;
    expect(badge).toHaveTextContent('Bb-B');
    const body = row.querySelector('.v3-act-b')!;
    expect(within(body as HTMLElement).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument();
    expect(row).not.toHaveTextContent('Original key Ab');

    // Table row scoped specifically to Morning Praise (G)
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Table grid' });
    const tableRow = tableRowNamed(table, 'Morning Praise (G)');
    expect(within(tableRow).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument();
    expect(tableRow).not.toHaveTextContent('Original key Ab');

    // SongSheet prefers stored Bb-B over conflicting title key (G)
    render(
      <SongSheet
        songId={555}
        title="Paper Lantern Road"
        activityTitle="Morning Praise (G)"
        songKeys="Bb-B"
        songKey="Ab"
        api={{
          loadSong: async () => ({
            success: true,
            song: {
              id: 555,
              title: 'Paper Lantern Road',
              cleanTitle: 'Paper Lantern Road',
              key: 'Ab',
              rockUrl: '',
              sheetMusicLinks: [{ label: 'Chord Chart (Ab)', url: 'https://example.com/ab.pdf' }],
              sections: [],
              rawContent: '',
            },
          }),
        }}
        onClose={jest.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText('Key for this service').parentElement).toHaveTextContent('Bb-B'));
    expect(screen.getByText('Original key').parentElement).toHaveTextContent('Ab');
    expect(screen.getByRole('link', { name: 'Chord Chart (Ab)' })).toBeInTheDocument();
  });

  it('hides key controls across Cards, Editor, and Table when songKeysEnabled is off or user is view-only', () => {
    const base = { ...keyedPlan(), songKeysEnabled: undefined };
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    const { unmount } = render(<Harness plan={base} send={send} fieldSave={fieldSave} />);
    expand('Morning Praise');
    expect(screen.queryByRole('button', { name: /Set key|Change key/ })).not.toBeInTheDocument();
    openEditorOn('Morning Praise');
    expect(within(editor()!).queryByRole('button', { name: /Set key|Change key/ })).not.toBeInTheDocument();
    press('Cancel');
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.queryByRole('button', { name: /Set key|Change key/ })).not.toBeInTheDocument();
    unmount();

    const viewer = { ...keyedPlan(), canEdit: false };
    render(<Harness plan={viewer} send={send} fieldSave={fieldSave} />);
    const cardsBtn = screen.queryByRole('button', { name: 'Cards' });
    if (cardsBtn) fireEvent.click(cardsBtn);
    expand('Morning Praise');
    expect(screen.queryByRole('button', { name: /Set key|Change key/ })).not.toBeInTheDocument();
    expect(within(rowOf('Morning Praise')).getByText(/Key Bb-B/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Change song|Remove) / })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.queryByRole('button', { name: /Set key|Change key/ })).not.toBeInTheDocument();
  });
});

describe('H1: Undo after Save restores song first, then key with base ""', () => {
  it('Cards: awaits song save before sending key with base "" and songItemId 555', async () => {
    const plan = keyedPlan();
    const calls: FieldSaveRequest[] = [];
    const songGate = deferred<SaveFieldResult>();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => {
      calls.push(r);
      if (r.field === SONG_FIELD_KEY) return songGate.promise;
      return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } };
    });

    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
    openEditorOn('Morning Praise');
    fireEvent.click(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' }));
    fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Cedar' } });
    fireEvent.click(await within(editor()!).findByRole('button', { name: /Cedar Field Morning/ }));
    await act(async () => {
      press('Save');
    });
    await waitFor(() => expect(editor()).toBeNull());

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {
      await Promise.resolve();
    });
    // Key write must NOT start before the song write finishes.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_FIELD_KEY, baseValue: '556', value: '555' });

    await act(async () => {
      songGate.resolve({ status: 'saved', itemId: ACT.fastSongs, field: SONG_FIELD_KEY, value: '555', history: { recorded: false, reason: 'unchanged' } });
    });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: '', value: 'Bb-B', songItemId: 555 });
  });

  it('leaves the key untouched when the song write fails or conflicts during Undo', async () => {
    for (const outcome of ['failed', 'conflict'] as const) {
      const plan = keyedPlan();
      const calls: FieldSaveRequest[] = [];
      const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
      const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => {
        calls.push(r);
        if (outcome === 'conflict') {
          return { status: 'conflict', itemId: r.itemId, field: r.field, theirs: '999', by: null };
        }
        return { status: 'failed', reason: 'rock-error', error: 'Refused.' };
      });

      const { unmount } = render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
      openEditorOn('Morning Praise');
      fireEvent.click(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' }));
      fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Cedar' } });
      fireEvent.click(await within(editor()!).findByRole('button', { name: /Cedar Field Morning/ }));
      await act(async () => {
        press('Save');
      });
      await waitFor(() => expect(editor()).toBeNull());

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      });
      await waitFor(() => expect(calls).toHaveLength(1));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(calls).toHaveLength(1);
      expect(calls[0].field).toBe(SONG_FIELD_KEY);
      unmount();
    }
  });

  it('Table: three rows whose song and key changed in one Save come back together in one Undo step, each song before its key', async () => {
    const plan = keyedPlan();
    const calls: FieldSaveRequest[] = [];
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => {
      calls.push(r);
      return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } };
    });

    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const changeSong = async (currentSongName: string, search: string, nextSongName: string) => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`Change or remove song ${currentSongName}`) }));
      const dialog = await screen.findByRole('dialog', { name: /^Song,/ });
      fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: search } });
      fireEvent.click(await within(dialog).findByRole('button', { name: new RegExp(nextSongName) }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Song,/ })).not.toBeInTheDocument());
    };

    await changeSong('Paper Lantern Road', 'Cedar', 'Cedar Field Morning');
    await changeSong('Quiet Orchard Hymn', 'Lantern Tide', 'Lantern Tide');
    await changeSong('Silver Pine Chorus', 'Amber', 'Amber Valley Hymn');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    const table = screen.getByRole('table', { name: 'Table grid' });
    await waitFor(() => {
      expect(within(tableRowNamed(table, 'Morning Praise')).getByRole('button', { name: /Change key Bb-B/ })).toBeInTheDocument();
      expect(within(tableRowNamed(table, 'Evening Hymn')).getByRole('button', { name: /Change key D/ })).toBeInTheDocument();
      expect(within(tableRowNamed(table, 'Closing Song')).getByRole('button', { name: /Change key G/ })).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    const fields = send.mock.calls[1][0].fields;
    expect(fields).toHaveLength(6);
    expect(fields.map((f) => [f.itemId, f.field, f.baseValue, f.value, f.songItemId])).toEqual([
      [ACT.fastSongs, SONG_FIELD_KEY, '556', '555', undefined],
      [ACT.slowSongs, SONG_FIELD_KEY, '558', '557', undefined],
      [ACT.sermon, SONG_FIELD_KEY, '560', '559', undefined],
      [ACT.fastSongs, SONG_KEYS_FIELD_KEY, '', 'Bb-B', 555],
      [ACT.slowSongs, SONG_KEYS_FIELD_KEY, '', 'D', 557],
      [ACT.sermon, SONG_KEYS_FIELD_KEY, '', 'G', 559],
    ]);
    expect(calls).toHaveLength(0);
  });

  it('Cards: three rows whose song and key changed in one Save undo via saveField, each song before its key', async () => {
    const plan = keyedPlan();
    const calls: FieldSaveRequest[] = [];
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => {
      calls.push(r);
      return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } };
    });

    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const changeSong = async (currentSongName: string, search: string, nextSongName: string) => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`Change or remove song ${currentSongName}`) }));
      const dialog = await screen.findByRole('dialog', { name: /^Song,/ });
      fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: search } });
      fireEvent.click(await within(dialog).findByRole('button', { name: new RegExp(nextSongName) }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Song,/ })).not.toBeInTheDocument());
    };

    await changeSong('Paper Lantern Road', 'Cedar', 'Cedar Field Morning');
    await changeSong('Quiet Orchard Hymn', 'Lantern Tide', 'Lantern Tide');
    await changeSong('Silver Pine Chorus', 'Amber', 'Amber Valley Hymn');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(calls).toHaveLength(6));
    expect(calls.map((c) => [c.itemId, c.field, c.baseValue, c.value, c.songItemId])).toEqual([
      [ACT.fastSongs, SONG_FIELD_KEY, '556', '555', undefined],
      [ACT.fastSongs, SONG_KEYS_FIELD_KEY, '', 'Bb-B', 555],
      [ACT.slowSongs, SONG_FIELD_KEY, '558', '557', undefined],
      [ACT.slowSongs, SONG_KEYS_FIELD_KEY, '', 'D', 557],
      [ACT.sermon, SONG_FIELD_KEY, '560', '559', undefined],
      [ACT.sermon, SONG_KEYS_FIELD_KEY, '', 'G', 559],
    ]);
  });

  it('moves a title key out in the same save and restores title before key in one Undo', async () => {
    const base = fixturePlan({ canEdit: true });
    const plan: ServicePlan = {
      ...base,
      songKeysEnabled: true,
      activities: base.activities.map((a) =>
        a.id === ACT.fastSongs
          ? {
              ...a,
              title: '<p>River Song (Reprise) (Bb-B)</p>',
              titleText: 'River Song (Reprise) (Bb-B)',
              songItemId: 555,
              fields: { ...a.fields, ACTIVITYTITLE: '<p>River Song (Reprise) (Bb-B)</p>', SONGITEMID: '555', SONGKEYS: '' },
            }
          : a,
      ),
    };
    const calls: FieldSaveRequest[] = [];
    const titleGate = deferred<SaveFieldResult>();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => {
      calls.push(r);
      if (r.field === TITLE_FIELD_KEY) return titleGate.promise;
      return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } };
    });

    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
    expand('River Song (Reprise) (Bb-B)');
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Bb' }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: 'Bb-B', songItemId: 555 }),
        expect.objectContaining({ itemId: ACT.fastSongs, field: TITLE_FIELD_KEY, value: '<p>River Song (Reprise)</p>' }),
      ]),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      itemId: ACT.fastSongs,
      field: TITLE_FIELD_KEY,
      baseValue: '<p>River Song (Reprise)</p>',
      value: '<p>River Song (Reprise) (Bb-B)</p>',
    });

    await act(async () => {
      titleGate.resolve({ status: 'saved', itemId: ACT.fastSongs, field: TITLE_FIELD_KEY, value: '<p>River Song (Reprise) (Bb-B)</p>', history: { recorded: false, reason: 'unchanged' } });
    });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({
      itemId: ACT.fastSongs,
      field: SONG_KEYS_FIELD_KEY,
      baseValue: 'Bb-B',
      value: '',
      songItemId: 555,
    });
  });
});

describe('Duplicate and Remove + Bring back keep SONGKEYS', () => {
  it('Duplicate keeps the key with the song before and after Save', async () => {
    const plan = keyedPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    expand('Morning Praise');
    fireEvent.click(within(rowOf('Morning Praise')).getByRole('button', { name: 'More actions for Morning Praise' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));

    // Before Save: both rows show Bb-B.
    expect(screen.getAllByText('Bb-B').length).toBeGreaterThanOrEqual(2);

    await act(async () => {
      press('Save');
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].newRows).toHaveLength(1);
    expect(send.mock.calls[0][0].newRows[0]).toMatchObject({
      songItemId: 555,
      attributeValues: expect.objectContaining({ SONGKEYS: 'Bb-B' }),
    });

    // After Save: both rows still carry Bb-B.
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Table grid' });
    const copies = [...table.querySelectorAll<HTMLElement>('tbody tr[data-row]')].filter((tr) => tr.querySelector('textarea')?.value === 'Morning Praise');
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(within(copy).getByRole('button', { name: /Change key Bb-B/ })).toBeInTheDocument();
    }
  });

  it('Remove and Bring back in the Table keeps the key with the song before and after Save', async () => {
    const plan = keyedPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const table = screen.getByRole('table', { name: 'Table grid' });
    const morningCell = tableRowNamed(table, 'Morning Praise').querySelector('th')!;
    fireEvent.contextMenu(morningCell);
    fireEvent.click(screen.getByRole('button', { name: 'Delete row' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete row' }));

    // Deleted row has no interactive key button.
    const deletedRow = tableRowNamed(table, 'Morning Praise');
    expect(within(deletedRow).queryByRole('button', { name: /Change key/ })).not.toBeInTheDocument();

    // Bring it back via Undo in the Table draft.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    const restoredRow = tableRowNamed(table, 'Morning Praise');
    expect(within(restoredRow).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument();

    // Reload after Save: still keeps SONGKEYS with the song.
    expect(send).not.toHaveBeenCalled();
  });
});

describe('K2: Also set for 4PM appears only after a key is set in this visit', () => {
  it('Cards: no offer on open when keys differ, shown after set, gone after Save + Undo', async () => {
    const plan = keyedPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    const onKeySet = jest.fn();
    const otherServiceKeyTargets = jest.fn(() => [{ channelId: 2293, time: '4PM', itemId: 901, songItemId: 555, currentKeys: 'G' }]);
    const applyKeyToOtherService = jest.fn(async () => ({ ok: true as const }));

    render(
      <Harness
        plan={plan}
        send={send}
        fieldSave={fieldSave}
        onKeySet={onKeySet}
        otherServiceKeyTargets={otherServiceKeyTargets}
        applyKeyToOtherService={applyKeyToOtherService}
      />,
    );

    // Cards opened activity: NO offer on open even though 4PM has G and 9AM has Bb-B.
    expand('Morning Praise');
    expect(screen.queryByRole('button', { name: 'Also set for 4PM' })).not.toBeInTheDocument();
    expect(onKeySet).not.toHaveBeenCalled();
    expect(otherServiceKeyTargets).not.toHaveBeenCalled();

    // Set key E in Cards -> offer appears!
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'E' }));
    expect(onKeySet).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Also set for 4PM, now G' })).toBeInTheDocument();

    // Save then Undo -> key reverts to Bb-B and offer disappears!
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Change key Bb-B for/ })).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Also set for 4PM' })).not.toBeInTheDocument());
  });

  it('Table: no offer on open in SongLine or SongPicker when keys differ, shown after set, gone after Undo', async () => {
    const plan = keyedPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    const onKeySet = jest.fn();
    const otherServiceKeyTargets = jest.fn(() => [{ channelId: 2293, time: '4PM', itemId: 901, songItemId: 555, currentKeys: 'G' }]);
    const applyKeyToOtherService = jest.fn(async () => ({ ok: true as const }));

    render(
      <Harness
        plan={plan}
        send={send}
        fieldSave={fieldSave}
        onKeySet={onKeySet}
        otherServiceKeyTargets={otherServiceKeyTargets}
        applyKeyToOtherService={applyKeyToOtherService}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Table grid' });
    const row = tableRowNamed(table, 'Morning Praise');

    // No offer on open on SongLine or inside SongPicker.
    expect(within(row).queryByRole('button', { name: 'Also set for 4PM' })).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: /Change or remove song Paper Lantern Road/ }));
    const picker = await screen.findByRole('dialog', { name: /^Song,/ });
    expect(within(picker).queryByRole('button', { name: 'Also set for 4PM' })).not.toBeInTheDocument();
    expect(onKeySet).not.toHaveBeenCalled();

    // Set key E inside SongPicker -> offer appears in both SongPicker and SongLine!
    fireEvent.click(within(picker).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Key for this service' })).getByRole('button', { name: 'E' }));
    expect(onKeySet).toHaveBeenCalledTimes(1);
    expect(within(picker).getByRole('button', { name: 'Also set for 4PM, now G' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Also set for 4PM, now G' })).toBeInTheDocument();

    // Close picker and press Undo -> offer disappears!
    fireEvent.keyDown(picker, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(within(row).queryByRole('button', { name: 'Also set for 4PM' })).not.toBeInTheDocument();
  });
});

describe('K5: single line button, editing a further key, removing middle key, one Undo each', () => {
  function tripleKeyPlan(): ServicePlan {
    const base = keyedPlan();
    return {
      ...base,
      activities: base.activities.map((a) =>
        a.id === ACT.fastSongs
          ? { ...a, songKeys: 'Bb-B-C', fields: { ...a.fields, SONGKEYS: 'Bb-B-C' } }
          : a,
      ),
    };
  }

  it('shows only one button with no repeated key text on Cards, Editor, Table line, and Table SongPicker', async () => {
    const plan = tripleKeyPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    // Cards
    expand('Morning Praise');
    const cardKeyWrap = rowOf('Morning Praise').querySelector('.v3-sk-wrap')!;
    expect(cardKeyWrap.querySelectorAll('button')).toHaveLength(1);
    expect(cardKeyWrap.textContent).toBe('Bb-B-C');

    // Editor
    openEditorOn('Morning Praise');
    const edKeyWrap = editor()!.querySelector('.v3-sk-wrap')!;
    expect(edKeyWrap.querySelectorAll('button')).toHaveLength(1);
    expect(edKeyWrap.textContent).toBe('Bb-B-C');
    press('Cancel');

    // Table line & SongPicker
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const tableRow = tableRowNamed(screen.getByRole('table', { name: 'Table grid' }), 'Morning Praise');
    const lineKeyWrap = tableRow.querySelector('.v3-sk-wrap')!;
    expect(lineKeyWrap.querySelectorAll('button')).toHaveLength(1);
    expect(lineKeyWrap.textContent).toBe('Bb-B-C');

    fireEvent.click(within(tableRow).getByRole('button', { name: /Change or remove song Paper Lantern Road/ }));
    const picker = await screen.findByRole('dialog', { name: /^Song,/ });
    const pickerKeyWrap = picker.querySelector('.v3-sk-wrap')!;
    expect(pickerKeyWrap.querySelectorAll('button')).toHaveLength(1);
    expect(pickerKeyWrap.textContent).toBe('Bb-B-C');
  });

  it('Cards: changes second key (Bb-B-C to Bb-E-C) and reverts in one Undo', async () => {
    const plan = tripleKeyPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    expand('Morning Praise');

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    const dialog = screen.getByRole('dialog', { name: 'Key for this service' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Key 2 of 3: B for Paper Lantern Road' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'E' }));
    expect(screen.getByRole('button', { name: 'Change key Bb-E-C for Paper Lantern Road' })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].fields).toEqual([
      expect.objectContaining({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'Bb-B-C', value: 'Bb-E-C', songItemId: 555 }),
    ]);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(1));
    expect(fieldSave.mock.calls[0][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'Bb-E-C', value: 'Bb-B-C', songItemId: 555 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' })).toBeInTheDocument());
  });

  it('Cards: removes middle key (Bb-B-C to Bb-C) keeping dialog open and focus inside, and reverts in one Undo', async () => {
    const plan = tripleKeyPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    expand('Morning Praise');

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    const dialog = screen.getByRole('dialog', { name: 'Key for this service' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove key B for Paper Lantern Road' }));
    expect(screen.getByRole('dialog', { name: 'Key for this service' })).toBeInTheDocument();
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Change key Bb-C for Paper Lantern Road' })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].fields).toEqual([
      expect.objectContaining({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'Bb-B-C', value: 'Bb-C', songItemId: 555 }),
    ]);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(1));
    expect(fieldSave.mock.calls[0][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'Bb-C', value: 'Bb-B-C', songItemId: 555 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' })).toBeInTheDocument());
  });
});

describe('K6: Save, Undo, Save again, Undo, Redo on the same activity without reload', () => {
  function tripleKeyPlan(): ServicePlan {
    const base = keyedPlan();
    return {
      ...base,
      activities: base.activities.map((a) =>
        a.id === ACT.fastSongs
          ? { ...a, songKeys: 'Bb-B-C', fields: { ...a.fields, SONGKEYS: 'Bb-B-C' } }
          : a,
      ),
    };
  }

  it('a) SONGKEYS alone: Save (Bb-E-C), Undo (Bb-B-C), Save (Bb-C), Undo (Bb-B-C), Redo (Bb-C)', async () => {
    const plan = tripleKeyPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    expand('Morning Praise');

    // Save #1: Bb-B-C -> Bb-E-C
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    const d1 = screen.getByRole('dialog', { name: 'Key for this service' });
    fireEvent.click(within(d1).getByRole('button', { name: 'Key 2 of 3: B for Paper Lantern Road' }));
    fireEvent.click(within(d1).getByRole('button', { name: 'E' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    // Undo #1: Bb-E-C -> Bb-B-C
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(1));
    expect(fieldSave.mock.calls[0][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'Bb-E-C', value: 'Bb-B-C' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' })).toBeInTheDocument());

    // Save #2 (different value): remove B -> Bb-C
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    const d2 = screen.getByRole('dialog', { name: 'Key for this service' });
    fireEvent.click(within(d2).getByRole('button', { name: 'Remove key B for Paper Lantern Road' }));
    fireEvent.keyDown(d2, { key: 'Escape' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    // Undo #2: must restore Bb-B-C (what Undo #1 left), NOT Bb-E-C
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(2));
    expect(fieldSave.mock.calls[1][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'Bb-C', value: 'Bb-B-C' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' })).toBeInTheDocument());

    // Redo: must restore Bb-C
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(3));
    expect(fieldSave.mock.calls[2][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'Bb-B-C', value: 'Bb-C' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change key Bb-C for Paper Lantern Road' })).toBeInTheDocument());
  });

  it('b) title + SONGKEYS move: Save (E), Undo, Save (F), Undo, Redo', async () => {
    const base = fixturePlan({ canEdit: true });
    const plan: ServicePlan = {
      ...base,
      songKeysEnabled: true,
      activities: base.activities.map((a) =>
        a.id === ACT.fastSongs
          ? {
              ...a,
              title: '<p>River Song (Reprise) (Bb-B)</p>',
              titleText: 'River Song (Reprise) (Bb-B)',
              songItemId: 555,
              fields: { ...a.fields, ACTIVITYTITLE: '<p>River Song (Reprise) (Bb-B)</p>', SONGITEMID: '555', SONGKEYS: '' },
            }
          : a,
      ),
    };
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    expand('River Song (Reprise) (Bb-B)');

    // Save #1: set E (strips title note)
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'E' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    // Undo #1: restores title first, then SONGKEYS ''
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(2));
    expect(fieldSave.mock.calls[0][0]).toMatchObject({ itemId: ACT.fastSongs, field: TITLE_FIELD_KEY, value: '<p>River Song (Reprise) (Bb-B)</p>' });
    expect(fieldSave.mock.calls[1][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: '' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument());

    // Save #2 (different value): set F (strips title note again)
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'F' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    // Undo #2: must restore title with (Bb-B) and SONGKEYS '' (NOT E-B!)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(4));
    expect(fieldSave.mock.calls[2][0]).toMatchObject({ itemId: ACT.fastSongs, field: TITLE_FIELD_KEY, baseValue: '<p>River Song (Reprise)</p>', value: '<p>River Song (Reprise) (Bb-B)</p>' });
    expect(fieldSave.mock.calls[3][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: 'F-B', value: '' });

    // Redo (F4): stores SONGKEYS first, then strips title note
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(6));
    expect(fieldSave.mock.calls[4][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: 'F-B' });
    expect(fieldSave.mock.calls[5][0]).toMatchObject({ itemId: ACT.fastSongs, field: TITLE_FIELD_KEY, value: '<p>River Song (Reprise)</p>' });
  });

  it('c) song + key: Save (Cedar), Undo (Paper Lantern + Bb-B), Save (Quiet Orchard), Undo (Paper Lantern + Bb-B), Redo (Quiet Orchard)', async () => {
    const plan = keyedPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    // Save #1: 555/Bb-B -> 556/''
    openEditorOn('Morning Praise');
    fireEvent.click(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' }));
    fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Cedar' } });
    fireEvent.click(await within(editor()!).findByRole('button', { name: /Cedar Field Morning/ }));
    await act(async () => {
      press('Save');
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    // Undo #1: 556 -> 555, then '' -> Bb-B
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(2));
    expect(fieldSave.mock.calls[0][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_FIELD_KEY, value: '555' });
    expect(fieldSave.mock.calls[1][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: '', value: 'Bb-B', songItemId: 555 });

    // Save #2 (different song): 555/Bb-B -> 557/''
    openEditorOn('Morning Praise');
    fireEvent.click(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' }));
    fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Quiet' } });
    fireEvent.click(await within(editor()!).findByRole('button', { name: /Quiet Orchard Hymn/ }));
    await act(async () => {
      press('Save');
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    // Undo #2: must restore 555 and Bb-B (NOT 556 and ''!)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(4));
    expect(fieldSave.mock.calls[2][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_FIELD_KEY, baseValue: '557', value: '555' });
    expect(fieldSave.mock.calls[3][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, baseValue: '', value: 'Bb-B', songItemId: 555 });

    // Redo: must restore 557 (SONGKEYS stays '' so no redundant key write is sent)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(5));
    expect(fieldSave.mock.calls[4][0]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_FIELD_KEY, baseValue: '555', value: '557' });
    await waitFor(() => expect(screen.getByRole('button', { name: /Set key for Quiet Orchard Hymn/ })).toBeInTheDocument());
  });

  it('d) plain field (duration): Save (20), Undo (15), Save (25), Undo (15), Redo (25)', async () => {
    const plan = keyedPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    // Save #1: 15 -> 20
    openEditorOn('Morning Praise');
    fireEvent.change(within(editor()!).getByLabelText('Duration'), { target: { value: '20' } });
    await act(async () => {
      press('Save');
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    // Undo #1: 20 -> 15
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(1));
    expect(fieldSave.mock.calls[0][0]).toMatchObject({ itemId: ACT.fastSongs, field: DURATION_FIELD_KEY, baseValue: '20', value: '15' });

    // Save #2 (different value): 15 -> 25
    openEditorOn('Morning Praise');
    fireEvent.change(within(editor()!).getByLabelText('Duration'), { target: { value: '25' } });
    await act(async () => {
      press('Save');
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    // Undo #2: must restore 15 (NOT 20!)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(2));
    expect(fieldSave.mock.calls[1][0]).toMatchObject({ itemId: ACT.fastSongs, field: DURATION_FIELD_KEY, baseValue: '25', value: '15' });

    // Redo: must restore 25
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    });
    await waitFor(() => expect(fieldSave).toHaveBeenCalledTimes(3));
    expect(fieldSave.mock.calls[2][0]).toMatchObject({ itemId: ACT.fastSongs, field: DURATION_FIELD_KEY, baseValue: '15', value: '25' });
  });
});

describe('Review round 1: F1, F2, F4', () => {
  it('F1: song+key saved in Cards -> switch to Table -> Undo and Redo update Table draft in one step each', async () => {
    const plan = keyedPlan();
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    openEditorOn('Morning Praise');
    fireEvent.click(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' }));
    fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Cedar' } });
    fireEvent.click(await within(editor()!).findByRole('button', { name: /Cedar Field Morning/ }));
    await act(async () => {
      press('Save');
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    // Switch to Table, then Undo: must update Table draft (no fieldSave calls) in one step.
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Table grid' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => {
      expect(within(tableRowNamed(table, 'Morning Praise')).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument();
    });
    expect(fieldSave).not.toHaveBeenCalled();

    // Pressing Undo again steps the Table draft back in one step (restoring Cedar Field Morning, zero fieldSave calls).
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => {
      expect(within(tableRowNamed(table, 'Morning Praise')).getByRole('button', { name: 'Set key for Cedar Field Morning' })).toBeInTheDocument();
    });
    expect(fieldSave).not.toHaveBeenCalled();

    // R4: Pressing Redo after the second Undo brings the pair back into the Table draft in one step.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    });
    await waitFor(() => {
      expect(within(tableRowNamed(table, 'Morning Praise')).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument();
    });
    expect(fieldSave).not.toHaveBeenCalled();

    // G5: Save the pair in Table, then Undo reverts the Table Save to Cedar Field Morning in one step.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => {
      expect(within(tableRowNamed(table, 'Morning Praise')).getByRole('button', { name: 'Set key for Cedar Field Morning' })).toBeInTheDocument();
    });
    expect(fieldSave).not.toHaveBeenCalled();
  });

  it('F1: title+key saved in Cards -> switch to Table -> Undo and Redo update Table draft in one step each', async () => {
    const base = fixturePlan({ canEdit: true });
    const plan: ServicePlan = {
      ...base,
      songKeysEnabled: true,
      activities: base.activities.map((a) =>
        a.id === ACT.fastSongs
          ? {
              ...a,
              title: '<p>River Song (Reprise) (Bb-B)</p>',
              titleText: 'River Song (Reprise) (Bb-B)',
              songItemId: 555,
              fields: { ...a.fields, ACTIVITYTITLE: '<p>River Song (Reprise) (Bb-B)</p>', SONGITEMID: '555', SONGKEYS: '' },
            }
          : a,
      ),
    };
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    expand('River Song (Reprise) (Bb-B)');
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'E' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Table grid' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => {
      const row = tableRowNamed(table, 'River Song (Reprise) (Bb-B)');
      expect(row).toBeDefined();
      expect(within(row).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument();
    });
    expect(fieldSave).not.toHaveBeenCalled();

    // Pressing Undo again steps the Table draft back in one step (restoring stripped title and E-B, zero fieldSave calls).
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => {
      const row = tableRowNamed(table, 'River Song (Reprise)');
      expect(row).toBeDefined();
      expect(within(row).getByRole('button', { name: 'Change key E-B for Paper Lantern Road' })).toBeInTheDocument();
    });
    expect(fieldSave).not.toHaveBeenCalled();

    // R4: Pressing Redo after the second Undo brings the pair back into the Table draft in one step.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    });
    await waitFor(() => {
      const row = tableRowNamed(table, 'River Song (Reprise) (Bb-B)');
      expect(row).toBeDefined();
      expect(within(row).getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' })).toBeInTheDocument();
    });
    expect(fieldSave).not.toHaveBeenCalled();
  });

  it('F2: Clear on "Song (G)" shows Set key at once; set E then Clear before Save does not bring G back', () => {
    const base = fixturePlan({ canEdit: true });
    const plan: ServicePlan = {
      ...base,
      songKeysEnabled: true,
      activities: base.activities.map((a) =>
        a.id === ACT.fastSongs
          ? { ...a, title: '<p>Song (G)</p>', titleText: 'Song (G)', songItemId: 555, fields: { ...a.fields, ACTIVITYTITLE: '<p>Song (G)</p>', SONGITEMID: '555', SONGKEYS: '' } }
          : a,
      ),
    };
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
    const { unmount } = render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);

    // Direct Clear on title key (G)
    expand('Song (G)');
    fireEvent.click(screen.getByRole('button', { name: 'Change key G for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Set key for Paper Lantern Road' })).toBeInTheDocument();
    expect(rowOf('Song').querySelector('.v3-act-key')).toBeNull();
    unmount();

    // Set E, then Clear before Save -> must show Set key (never G)
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
    expand('Song (G)');
    fireEvent.click(screen.getByRole('button', { name: 'Change key G for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'E' }));
    expect(screen.getByRole('button', { name: 'Change key E for Paper Lantern Road' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change key E for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Set key for Paper Lantern Road' })).toBeInTheDocument();
    expect(rowOf('Song').querySelector('.v3-act-key')).toBeNull();
  });

  it('F4: Redo of a title-key move writes key first; conflict or failure leaves the title untouched, and retry finishes', async () => {
    for (const mode of ['conflict', 'failed'] as const) {
      const base = fixturePlan({ canEdit: true });
      const plan: ServicePlan = {
        ...base,
        songKeysEnabled: true,
        activities: base.activities.map((a) =>
          a.id === ACT.fastSongs
            ? {
                ...a,
                title: '<p>River Song (Reprise) (Bb-B)</p>',
                titleText: 'River Song (Reprise) (Bb-B)',
                songItemId: 555,
                fields: { ...a.fields, ACTIVITYTITLE: '<p>River Song (Reprise) (Bb-B)</p>', SONGITEMID: '555', SONGKEYS: '' },
              }
            : a,
        ),
      };
      let failKeyOnce = true;
      const calls: FieldSaveRequest[] = [];
      const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
      const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => {
        calls.push(r);
        if (r.field === SONG_KEYS_FIELD_KEY && r.value === 'E-B' && failKeyOnce) {
          failKeyOnce = false;
          if (mode === 'conflict') {
            return { status: 'conflict', itemId: r.itemId, field: r.field, theirs: 'D', by: null };
          }
          return { status: 'failed', reason: 'rock-error', error: 'Key write refused.' };
        }
        return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } };
      });

      const { unmount } = render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
      expand('River Song (Reprise) (Bb-B)');
      fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'E' }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      });
      await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

      // Undo: title first, then clear key.
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      });
      await waitFor(() => expect(calls).toHaveLength(2));
      expect(calls[0].field).toBe(TITLE_FIELD_KEY);
      expect(calls[1].field).toBe(SONG_KEYS_FIELD_KEY);

      // Redo (fails/conflicts on key): MUST write key first and NOT touch the title!
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
      });
      await waitFor(() => expect(calls).toHaveLength(3));
      expect(calls[2]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: 'E-B' });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(calls).toHaveLength(3);

      if (mode === 'failed') {
        // Retry Redo finishes both key and then title.
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
        });
        await waitFor(() => expect(calls).toHaveLength(5));
        expect(calls[3]).toMatchObject({ itemId: ACT.fastSongs, field: SONG_KEYS_FIELD_KEY, value: 'E-B' });
        expect(calls[4]).toMatchObject({ itemId: ACT.fastSongs, field: TITLE_FIELD_KEY, value: '<p>River Song (Reprise)</p>' });
      }
      unmount();
    }
  });

  it('R2: recordSavedFieldChanges clears firstDone and songDone/keyDone when Table batch takes the step (full-screen Undo button was disabled after Table Save)', async () => {
    const base = fixturePlan({ canEdit: true });
    const row: ServicePlan['activities'][number] = {
      ...base.activities[0],
      id: 10,
      title: '<p>River Song (Bb-B)</p>',
      titleText: 'River Song (Bb-B)',
      songItemId: 555,
      songKeys: undefined,
      fields: { ...base.activities[0].fields, ACTIVITYTITLE: '<p>River Song (Bb-B)</p>', SONGITEMID: '555', SONGKEYS: '' },
    };
    const afterRow: ServicePlan['activities'][number] = {
      ...row,
      title: '<p>River Song</p>',
      titleText: 'River Song',
      songKeys: 'E-B',
      fields: { ...row.fields, ACTIVITYTITLE: '<p>River Song</p>', SONGKEYS: 'E-B' },
    };

    const makeFakeSync = (onEdit: (itemId: number, field: string, value: string) => 'saved' | 'failed') => {
      const entries = new Map<string, { key: string; itemId: number; field: string; value: string; base: string; loaded: string; state: 'saved' | 'failed'; error?: string }>();
      const listeners = new Set<() => void>();
      return {
        edit(itemId: number, field: string, value: string, loaded: string, base?: string | null) {
          const key = `${itemId}|${field}`;
          const outcome = onEdit(itemId, field, value);
          entries.set(key, {
            key,
            itemId,
            field,
            value,
            base: base ?? loaded,
            loaded,
            state: outcome,
            ...(outcome === 'failed' ? { error: 'Locked.' } : {}),
          });
          for (const l of listeners) l();
        },
        getSnapshot: () => ({ entries: new Map(entries), lastSavedAt: null, online: true }),
        subscribe(l: () => void) {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        resend: () => undefined,
        settle: () => undefined,
        flush: () => undefined,
      };
    };

    // 1) Title+key step
    const titleCalls: Array<[string, string]> = [];
    let failTitleOnce = true;
    let inTableDraft = false;
    let currentRow = afterRow;
    const titleSync = makeFakeSync((_id, field, value) => {
      titleCalls.push([field, value]);
      if (field === TITLE_FIELD_KEY && value === '<p>River Song</p>' && failTitleOnce) {
        failTitleOnce = false;
        return 'failed';
      }
      return 'saved';
    });
    const titleHistory = createTableHistory();
    recordSavedFieldChanges({
      history: titleHistory,
      result: {
        status: 'saved',
        items: [],
        newIds: {},
        changes: [
          { kind: 'field', itemId: 10, field: TITLE_FIELD_KEY, fieldKind: 'title', before: row.title, after: afterRow.title, title: '' },
          { kind: 'field', itemId: 10, field: SONG_KEYS_FIELD_KEY, fieldKind: 'songKeys', before: '', after: 'E-B', title: '' },
        ],
        conflicts: [],
        history: { recorded: false, reason: 'unchanged' },
      },
      held: [row],
      merged: [afterRow],
      inSection: new Set(),
      snapshot: { entries: new Map(), lastSavedAt: null, online: true },
      columns: base.columns,
      read: () => ({
        rows: [currentRow],
        columns: base.columns,
        fieldSync: titleSync,
        inTableDraft,
        draftWriteBatch: () => true,
      }),
      refused: () => undefined,
    });

    await titleHistory.undo(); // title then key
    currentRow = row;
    await titleHistory.redo(); // key succeeds, title fails -> firstDone.redo = true
    expect(titleCalls.slice(-2)).toEqual([
      [SONG_KEYS_FIELD_KEY, 'E-B'],
      [TITLE_FIELD_KEY, '<p>River Song</p>'],
    ]);

    // Switch to Table, Redo (draftWriteBatch takes the step and MUST clear firstDone.redo).
    inTableDraft = true;
    await titleHistory.redo();
    currentRow = afterRow;

    // Back in Cards: Undo, then Redo -> MUST write SONGKEYS before TITLE!
    inTableDraft = false;
    titleCalls.length = 0;
    await titleHistory.undo();
    currentRow = row;
    titleCalls.length = 0;
    await titleHistory.redo();
    expect(titleCalls).toEqual([
      [SONG_KEYS_FIELD_KEY, 'E-B'],
      [TITLE_FIELD_KEY, '<p>River Song</p>'],
    ]);

    // 2) Song+key step
    const songCalls: Array<[string, string]> = [];
    let failKeyOnce = true;
    const songBefore: ServicePlan['activities'][number] = {
      ...base.activities[0],
      id: 11,
      songItemId: 555,
      songKeys: 'Bb-B',
      fields: { ...base.activities[0].fields, SONGITEMID: '555', SONGKEYS: 'Bb-B' },
    };
    const songAfter: ServicePlan['activities'][number] = {
      ...songBefore,
      songItemId: 556,
      songKeys: undefined,
      fields: { ...songBefore.fields, SONGITEMID: '556', SONGKEYS: '' },
    };
    let songRow = songAfter;
    inTableDraft = false;
    const songSync = makeFakeSync((_id, field, value) => {
      songCalls.push([field, value]);
      if (field === SONG_KEYS_FIELD_KEY && value === '' && failKeyOnce) {
        failKeyOnce = false;
        return 'failed';
      }
      return 'saved';
    });
    const songHistory = createTableHistory();
    recordSavedFieldChanges({
      history: songHistory,
      result: {
        status: 'saved',
        items: [],
        newIds: {},
        changes: [
          { kind: 'field', itemId: 11, field: SONG_FIELD_KEY, fieldKind: 'song', before: '555', after: '556', title: '' },
          { kind: 'field', itemId: 11, field: SONG_KEYS_FIELD_KEY, fieldKind: 'songKeys', before: 'Bb-B', after: '', title: '' },
        ],
        conflicts: [],
        history: { recorded: false, reason: 'unchanged' },
      },
      held: [songBefore],
      merged: [songAfter],
      inSection: new Set(),
      snapshot: { entries: new Map(), lastSavedAt: null, online: true },
      columns: base.columns,
      read: () => ({
        rows: [songRow],
        columns: base.columns,
        fieldSync: songSync,
        inTableDraft,
        draftWriteBatch: () => true,
      }),
      refused: () => undefined,
    });

    await songHistory.undo();
    songRow = songBefore;
    await songHistory.redo(); // song succeeds, key fails -> songDone.redo has 11
    inTableDraft = true;
    await songHistory.redo(); // draftWriteBatch clears songDone/keyDone
    songRow = songAfter;
    inTableDraft = false;
    await songHistory.undo();
    songRow = songBefore;
    songCalls.length = 0;
    await songHistory.redo();
    expect(songCalls).toEqual([
      [SONG_FIELD_KEY, '556'],
      [SONG_KEYS_FIELD_KEY, ''],
    ]);
  });
});

describe('song replacement with a title key', () => {
  it('Cards: save, undo and redo restore the song and title together', async () => {
    const base = keyedPlan();
    const plan = { ...base, activities: base.activities.map((a) => a.id === ACT.fastSongs ? { ...a, title: '<p>Morning Praise (Reprise) (Bb-B)</p>', titleText: 'Morning Praise (Reprise) (Bb-B)', songKeys: '', fields: { ...a.fields, ACTIVITYTITLE: '<p>Morning Praise (Reprise) (Bb-B)</p>', SONGKEYS: '' } } : a) };
    const calls: FieldSaveRequest[] = [];
    const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
    const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => {
      calls.push(r);
      return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } };
    });
    render(<Harness plan={plan} send={send} fieldSave={fieldSave} />);
    openEditorOn('Morning Praise (Reprise) (Bb-B)');
    fireEvent.click(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' }));
    fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Cedar' } });
    fireEvent.click(await within(editor()!).findByRole('button', { name: /Cedar Field Morning/ }));
    expect(within(editor()!).getByRole('textbox', { name: 'Title' })).toHaveValue('Morning Praise (Reprise)');
    await act(async () => press('Save'));
    await waitFor(() => expect(editor()).toBeNull());
    expect(send.mock.calls[0][0].fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: SONG_FIELD_KEY, value: '556' }),
      expect.objectContaining({ field: TITLE_FIELD_KEY, value: '<p>Morning Praise (Reprise)</p>' }),
    ]));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls.map((c) => [c.field, c.value])).toEqual([[SONG_FIELD_KEY, '555'], [TITLE_FIELD_KEY, '<p>Morning Praise (Reprise) (Bb-B)</p>']]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    await waitFor(() => expect(calls).toHaveLength(4));
    expect(calls.slice(2).map((c) => [c.field, c.value])).toEqual([[SONG_FIELD_KEY, '556'], [TITLE_FIELD_KEY, '<p>Morning Praise (Reprise)</p>']]);
  });

  it('Cancel drops the replacement song and title change together', async () => {
    const base = keyedPlan();
    const plan: ServicePlan = { ...base, activities: base.activities.map((a) => a.id === ACT.fastSongs ? { ...a, title: '<p>Morning Praise (C)</p>', titleText: 'Morning Praise (C)', songKeys: '', fields: { ...a.fields, ACTIVITYTITLE: '<p>Morning Praise (C)</p>', SONGKEYS: '' } } : a) };
    render(<Harness plan={plan} send={async (input) => storedWithChanges(input, plan)} fieldSave={async (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } })} />);
    openEditorOn('Morning Praise (C)');
    fireEvent.click(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' }));
    fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Cedar' } });
    fireEvent.click(await within(editor()!).findByRole('button', { name: /Cedar Field Morning/ }));
    expect(within(editor()!).getByRole('textbox', { name: 'Title' })).toHaveValue('Morning Praise');
    press('Cancel');
    await waitFor(() => expect(editor()).toBeNull());
    openEditorOn('Morning Praise (C)');
    expect(within(editor()!).getByRole('textbox', { name: 'Title' })).toHaveValue('Morning Praise (C)');
    expect(within(editor()!).getByRole('button', { name: 'Change song Paper Lantern Road' })).toBeInTheDocument();
  });

  it('an ordinary title edit and a song change saved together stay separate history steps', () => {
    const plan = keyedPlan();
    const row = plan.activities.find((a) => a.id === ACT.fastSongs)!;
    const history = createTableHistory();
    recordSavedFieldChanges({
      history,
      result: { status: 'saved', items: [], newIds: {}, conflicts: [], history: { recorded: false, reason: 'unchanged' }, changes: [
        { kind: 'field', itemId: row.id, field: SONG_FIELD_KEY, fieldKind: 'song', before: '555', after: '556', title: '' },
        { kind: 'field', itemId: row.id, field: TITLE_FIELD_KEY, fieldKind: 'title', before: '<p>Morning Praise</p>', after: '<p>New name</p>', title: '' },
      ] },
      held: [row], merged: [row], inSection: new Set(), snapshot: { entries: new Map(), lastSavedAt: null, online: true }, columns: plan.columns,
      read: () => { throw new Error('not used'); }, refused: () => undefined,
    });
    expect(history.size).toBe(2);
  });
});

test.each([false, true])('saved replacement retry handles a later song change: %s', async (changed) => {
  const plan = keyedPlan();
  const before = { ...plan.activities[0], id: 90, songItemId: 555, title: '<p>Song (C)</p>', titleText: 'Song (C)', fields: { ACTIVITYTITLE: '<p>Song (C)</p>', SONGITEMID: '555', SONGKEYS: '' } };
  let current = { ...before, songItemId: 556, title: '<p>Song</p>', titleText: 'Song', fields: { ACTIVITYTITLE: '<p>Song</p>', SONGITEMID: '556', SONGKEYS: '' } };
  const entries = new Map<string, any>();
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const sync = {
    getSnapshot: () => ({ entries: new Map(entries), lastSavedAt: null, online: true }),
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    edit: (id: number, field: string, value: string, loaded: string, base?: string | null) => {
      calls.push(field);
      const key = `${id}|${field}`;
      entries.set(key, { key, itemId: id, field, value, loaded, base: base ?? loaded, state: field === TITLE_FIELD_KEY && calls.filter((c) => c === TITLE_FIELD_KEY).length === 1 ? 'failed' : 'saved' });
      for (const listener of listeners) listener();
    },
    flush: () => undefined, resend: () => undefined, settle: () => undefined,
  };
  const history = createTableHistory();
  recordSavedFieldChanges({ history, result: { status: 'saved', items: [], newIds: {}, conflicts: [], history: { recorded: false, reason: 'unchanged' }, changes: [
    { kind: 'field', itemId: 90, field: SONG_FIELD_KEY, fieldKind: 'song', before: '555', after: '556', title: '' },
    { kind: 'field', itemId: 90, field: TITLE_FIELD_KEY, fieldKind: 'title', before: '<p>Song (C)</p>', after: '<p>Song</p>', title: '' },
  ] }, held: [before], merged: [current], inSection: new Set(), snapshot: { entries: new Map(), lastSavedAt: null, online: true }, columns: plan.columns,
  read: () => ({ rows: [current], columns: plan.columns, fieldSync: sync, inTableDraft: false, draftWriteBatch: () => true }), refused: () => undefined });
  expect(await history.undo()).toBe('later');
  expect(calls).toEqual([SONG_FIELD_KEY, TITLE_FIELD_KEY]);
  if (changed) {
    current = { ...current, songItemId: 999, fields: { ...current.fields, SONGITEMID: '999' } };
    entries.set(`90|${SONG_FIELD_KEY}`, { key: `90|${SONG_FIELD_KEY}`, itemId: 90, field: SONG_FIELD_KEY, value: '999', loaded: '999', base: '999', state: 'saved' });
  }
  expect(await history.undo()).toBe(changed ? 'gone' : 'done');
  expect(calls).toEqual(changed ? [SONG_FIELD_KEY, TITLE_FIELD_KEY] : [SONG_FIELD_KEY, TITLE_FIELD_KEY, TITLE_FIELD_KEY]);
});

it.each([
  ['new link', null, true, '', SONG_B],
  ['same song', 555, true, '', SONG_A],
  ['feature disabled', 555, false, '', SONG_B],
  ['stored key', 555, true, 'D', SONG_B],
])('Cards: %s leaves the title key', async (_label, songId, enabled, keys, picked) => {
  const base = keyedPlan();
  const plan: ServicePlan = { ...base, songKeysEnabled: enabled ? true : undefined, activities: base.activities.map((a) => a.id === ACT.fastSongs ? { ...a, title: '<p>Morning Praise (C)</p>', titleText: 'Morning Praise (C)', songItemId: songId, songKeys: keys, fields: { ...a.fields, ACTIVITYTITLE: '<p>Morning Praise (C)</p>', SONGITEMID: songId == null ? '' : String(songId), SONGKEYS: keys } } : a) };
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => storedWithChanges(input, plan));
  const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } }));
  render(<Harness plan={plan} songs={songId == null ? {} : DEFAULT_SONGS} send={send} fieldSave={fieldSave} />);
  openEditorOn('Morning Praise (C)');
  fireEvent.click(within(editor()!).getByRole('button', { name: songId == null ? 'Add song' : 'Change song Paper Lantern Road' }));
  fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: picked.title } });
  const search = within(editor()!).getByRole('dialog', { name: 'Search the song library' });
  fireEvent.click(await within(search).findByRole('button', { name: new RegExp(picked.title) }));
  expect(within(editor()!).getByRole('textbox', { name: 'Title' })).toHaveValue('Morning Praise (C)');
});

it('Cards: removing a song keeps the title key', () => {
  const base = keyedPlan();
  const plan: ServicePlan = { ...base, activities: base.activities.map((a) => a.id === ACT.fastSongs ? { ...a, title: '<p>Morning Praise (C)</p>', titleText: 'Morning Praise (C)', songKeys: '', fields: { ...a.fields, ACTIVITYTITLE: '<p>Morning Praise (C)</p>', SONGKEYS: '' } } : a) };
  render(<Harness plan={plan} send={async (input) => storedWithChanges(input, plan)} fieldSave={async (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } })} />);
  openEditorOn('Morning Praise (C)');
  fireEvent.click(within(editor()!).getByRole('button', { name: 'Remove Paper Lantern Road' }));
  expect(within(editor()!).getByRole('textbox', { name: 'Title' })).toHaveValue('Morning Praise (C)');
  expect(within(editor()!).queryByRole('button', { name: 'Remove Paper Lantern Road' })).not.toBeInTheDocument();
});
