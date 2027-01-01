/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import type { ServicePlan } from '@/lib/v3/plan/types';
import type { EditorServices } from '@/v3/editor/types';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, configureStore, editorSession, fakeRock, seedRunsheets, unconfigureStore } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { saveDraft } from '@/server-actions/v3/plan/saveDraft';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { Harness, pressSave } from '../../__fixtures__/harness';

/*
 * Issue 671 on issue 251: a pasted song keeps both its keys. Copied on the real grid, carried by the clipboard's
 * HTML alone, pasted into a service that never held the song, saved by the real Save into a fake Rock, and read
 * back from it. All data is made up.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

// The block's own two modules are reached by name and by mark, so that this file also loads over a tree without them,
// where each test fails by what the grid does.
const BLOCK_ATTR = 'data-runsheet';
const SOURCE: string = '../source';
/** What was last copied here goes, so that a paste has the clipboard alone. */
function forgetCopy(): void {
  try {
    (jest.requireActual(SOURCE) as { forgetCopy: () => void }).forgetCopy();
  } catch {
    // No such module: nothing is kept.
  }
}

/** Service B in the fake Rock: its first row, "Welcome", holds no song. */
const SERVICE_B = 42;
const ROW = 1;
const SONG = 911;
const KEYS = { Id: 7100, Key: 'SONGKEYS', Name: 'Song keys', FieldTypeId: 1 };
const env = { ...process.env };
const fetched = global.fetch;
let copies: Array<Record<string, string>>;

beforeEach(() => {
  fakeDataCache.reset();
  ATTRIBUTES.push(KEYS);
  seedRunsheets();
  // The song library: "Morning Mercies", written in G.
  fakeRock.addItem(18, SONG, 1, {}, 'Morning Mercies');
  (fakeRock.items.get(SONG) as { Content?: string }).Content = '**Key:** G\n---\nVerse';
  configureStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
  forgetCopy();
  copies = [];
  document.execCommand = jest.fn(() => {
    const data: Record<string, string> = {};
    const event = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    event.clipboardData = { setData: (type: string, value: string) => (data[type] = value) };
    document.dispatchEvent(event);
    copies.push(data);
    return true;
  });
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});

afterEach(() => {
  cleanup();
  ATTRIBUTES.splice(ATTRIBUTES.indexOf(KEYS), 1);
  process.env = { ...env };
  global.fetch = fetched;
  unconfigureStore();
  delete (document as { execCommand?: unknown }).execCommand;
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

const grid = () => screen.getByRole('table', { name: /^(Table grid|Runsheet table)$/ });
const cell = (at: string) => grid().querySelector<HTMLElement>('[data-cell="' + at + '"]')!;
const select = (at: string) => {
  fireEvent.click(cell(at));
  act(() => cell(at).focus());
};
const key = (at: string, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(cell(at), { key: k, ...init });
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
const undo = () => fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
const redo = () => fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
/** The played key the song line of a cell shows, or null. */
const played = (at: string) => cell(at).querySelector('.v3-sk-pill')?.textContent ?? null;

/** Service A's Fast Songs, copied with the keys; the clipboard's two forms are all that is left of it. */
function copyFromA({ songKeys, library = 'G' }: { songKeys?: string; library?: string } = {}) {
  const base = fixturePlan({ canEdit: true });
  const plan: ServicePlan = {
    ...base,
    songKeysEnabled: true,
    activities: base.activities.map((activity) =>
      activity.id === ACT.fastSongs ? { ...activity, songItemId: SONG, fields: { ...activity.fields, SONGITEMID: String(SONG) }, ...(songKeys ? { songKeys } : {}) } : activity,
    ),
  };
  const songs: Record<number, WorkspaceSong[]> = { [ACT.fastSongs]: [{ id: SONG, title: 'Morning Mercies', ...(library ? { key: library } : {}) }] };
  const a = render(<Harness plan={plan} songs={songs} />);
  select('5:0');
  key('5:0', 'c', { ctrlKey: true });
  a.unmount();
  forgetCopy();
  return copies[copies.length - 1];
}

/** Service B as the route loads it from what Rock holds now: its plan and its songs. */
async function mountB(services?: EditorServices) {
  fakeDataCache.reset();
  const { details } = await loadSharedPlanDetails(SERVICE_B, true);
  const plan = buildServicePlan({ details, canEdit: true, roster: null });
  const songs = await loadWorkspaceSongs(plan);
  return render(<Harness plan={plan} songs={songs} send={saveDraft} services={services} />);
}

/** A paste as the browser raises it, then the wait for what it starts. */
async function paste(at: string, forms: Record<string, string>) {
  select(at);
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
  event.clipboardData = { getData: (type: string) => forms[type] ?? '' };
  act(() => void document.activeElement!.dispatchEvent(event));
  await settle();
}

async function save() {
  await pressSave();
  await settle();
}

const freshMount = async () => {
  cleanup();
  await mountB();
};

describe('a pasted song whose library key is all it has (T1)', () => {
  const ORIGINAL = 'Morning Mercies Original key G';

  it('reads its original key at once, after Save and after a fresh load, and stores no played key', async () => {
    const forms = copyFromA();
    // Decision K2: the words and the table other apps read carry no key.
    expect(forms['text/plain']).toBe('Fast Songs\nMorning Mercies');
    await mountB();
    expect(cell('0:0')).not.toHaveTextContent('Morning Mercies');
    await paste('0:0', forms);
    expect(cell('0:0')).toHaveTextContent(ORIGINAL);
    await save();
    expect(fakeRock.value(ROW, 'SONGITEMID')).toBe(String(SONG));
    expect(fakeRock.value(ROW, 'SONGKEYS') ?? '').toBe('');
    expect(cell('0:0')).toHaveTextContent(ORIGINAL);
    await freshMount();
    expect(cell('0:0')).toHaveTextContent(ORIGINAL);
    // No key is played here: the control still offers one.
    expect(played('0:0')).toBe('Set key');
  });

  it('is brought back right by Undo and Redo (T3)', async () => {
    const forms = copyFromA();
    await mountB();
    await paste('0:0', forms);
    undo();
    expect(cell('0:0')).not.toHaveTextContent('Morning Mercies');
    redo();
    expect(cell('0:0')).toHaveTextContent(ORIGINAL);
  });
});

describe('a pasted song with a played key (T2)', () => {
  it('shows it at once, after Save and after a fresh load, stored after its song, and gives way to the original key', async () => {
    const forms = copyFromA({ songKeys: 'D' });
    expect(forms['text/plain']).toBe('Fast Songs\nMorning Mercies (D)');
    await mountB();
    await paste('0:0', forms);
    expect(played('0:0')).toBe('D');
    expect(cell('0:0')).not.toHaveTextContent('Original key');
    await save();
    expect(fakeRock.value(ROW, 'SONGITEMID')).toBe(String(SONG));
    expect(fakeRock.value(ROW, 'SONGKEYS')).toBe('D');
    const stored = fakeRock.writes.flatMap((write) => {
      const body = write.body as { AttributeId?: number; EntityId?: number } | undefined;
      return write.url === '/AttributeValues' && body?.EntityId === ROW ? [body.AttributeId] : [];
    });
    expect(stored.indexOf(7002)).toBeGreaterThanOrEqual(0);
    expect(stored.indexOf(KEYS.Id)).toBeGreaterThan(stored.indexOf(7002));
    expect(played('0:0')).toBe('D');
    await freshMount();
    expect(played('0:0')).toBe('D');
    expect(cell('0:0')).not.toHaveTextContent('Original key');
    // The played key is taken away here: the song's own key shows again.
    fireEvent.click(cell('0:0').querySelector<HTMLElement>('.v3-sk-btn')!);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(cell('0:0')).toHaveTextContent('Morning Mercies Original key G');
  });

  it('is brought back right by Undo and Redo, both keys (T3)', async () => {
    const forms = copyFromA({ songKeys: 'D' });
    await mountB();
    await paste('0:0', forms);
    undo();
    expect(cell('0:0')).not.toHaveTextContent('Morning Mercies');
    redo();
    expect(cell('0:0')).toHaveTextContent('Morning Mercies');
    expect(played('0:0')).toBe('D');
    // The original key came along too: it shows once the played one is gone.
    fireEvent.click(cell('0:0').querySelector<HTMLElement>('.v3-sk-btn')!);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(cell('0:0')).toHaveTextContent('Morning Mercies Original key G');
  });
});

// The first three go by what the page read of the song, which is laid over the draft's knowledge on every render.
// Only a song the draft alone knows, picked or pasted here, tells whether a paste leaves that knowledge be.
describe('what the service already knows of a song (T4)', () => {
  /** The clipboard saying other things of song 911 than this service knows. */
  const saying = (forms: Record<string, string>, change: (song: { title: string; original?: string }) => void) => {
    const html = forms['text/html'].replace(new RegExp(BLOCK_ATTR + '="([^"]*)"'), (_, held) => {
      const block = JSON.parse(decodeURIComponent(held));
      change(block.rows[0].cells[0].song);
      return BLOCK_ATTR + '="' + encodeURIComponent(JSON.stringify(block)) + '"';
    });
    return { ...forms, 'text/html': html };
  };

  /** B holds the song on its first row, and so knows it; the paste goes to the second. */
  async function mountKnowing(libraryKey: string) {
    (fakeRock.items.get(SONG) as { Content?: string }).Content = libraryKey ? '**Key:** ' + libraryKey + '\n---\nVerse' : 'Verse';
    fakeRock.setValue(ROW, 'SONGITEMID', String(SONG));
    await mountB();
    expect(cell('0:0')).toHaveTextContent('Morning Mercies');
  }

  it('wins over what the clipboard says', async () => {
    const forms = saying(copyFromA(), (song) => {
      song.title = 'Another name';
      song.original = 'A';
    });
    await mountKnowing('G');
    await paste('1:0', forms);
    expect(cell('1:0')).toHaveTextContent('Morning Mercies Original key G');
    expect(cell('0:0')).toHaveTextContent('Morning Mercies Original key G');
  });

  it('keeps its original key when the clipboard carries none', async () => {
    const forms = copyFromA({ library: '' });
    await mountKnowing('G');
    await paste('1:0', forms);
    expect(cell('1:0')).toHaveTextContent('Morning Mercies Original key G');
    expect(cell('0:0')).toHaveTextContent('Morning Mercies Original key G');
  });

  it('shows no original key for a song whose library holds none, whatever the clipboard says', async () => {
    const forms = copyFromA();
    await mountKnowing('');
    await paste('1:0', forms);
    expect(cell('1:0')).toHaveTextContent('Morning Mercies');
    expect(cell('1:0')).not.toHaveTextContent('Original key');
  });

  /** The song is picked here, so only the draft knows it: no read of the page puts it back after a paste. */
  async function mountPicked(libraryKey = 'G') {
    await mountB({ searchSongs: async () => [{ id: String(SONG), title: 'Morning Mercies', ...(libraryKey ? { key: libraryKey } : {}) }] });
    fireEvent.contextMenu(cell('0:0'));
    fireEvent.click(within(await screen.findByRole('group', { name: /row actions for/ })).getByRole('button', { name: 'Add song' }));
    const dialog = await screen.findByRole('dialog', { name: /^Song, / });
    fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: 'Morn' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Morning Mercies/ }));
    expect(cell('0:0')).toHaveTextContent(libraryKey ? 'Morning Mercies Original key ' + libraryKey : 'Morning Mercies');
  }

  it('takes no original key from the clipboard for a song picked here without one', async () => {
    const forms = saying(copyFromA(), (song) => {
      song.original = 'A';
    });
    await mountPicked('');
    await paste('1:0', forms);
    for (const at of ['0:0', '1:0']) {
      expect(cell(at)).toHaveTextContent('Morning Mercies');
      expect(cell(at)).not.toHaveTextContent('Original key');
    }
  });

  it('lets a later copy name a song whose first copy carried only the stand-in', async () => {
    const real = copyFromA();
    const standIn = saying(real, (song) => {
      song.title = 'Song from the library';
      delete song.original;
    });
    await mountB();
    await paste('0:0', standIn);
    expect(cell('0:0')).toHaveTextContent('Song from the library');
    await paste('1:0', real);
    expect(cell('1:0')).toHaveTextContent('Morning Mercies Original key G');
    expect(cell('0:0')).toHaveTextContent('Morning Mercies Original key G');
  });

  it.each<[string, (song: { title: string; original?: string }) => void]>([
    ['another name and key', (song) => Object.assign(song, { title: 'Another name', original: 'A' })],
    ['no original key', (song) => delete song.original],
  ])('keeps what a pick here told it over a clipboard with %s', async (_, change) => {
    const forms = saying(copyFromA(), change);
    await mountPicked();
    await paste('1:0', forms);
    expect(cell('1:0')).toHaveTextContent('Morning Mercies Original key G');
    expect(cell('0:0')).toHaveTextContent('Morning Mercies Original key G');
  });
});
