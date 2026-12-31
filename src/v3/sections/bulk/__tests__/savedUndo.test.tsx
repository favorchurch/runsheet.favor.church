/**
 * @jest-environment jsdom
 */
/**
 * Runsheet 255 (A4): Undo of what a Save of the Table stored about sections. The real screens over the real server
 * code, the in-memory Rock and version store. Made-up rows.
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { durationToStored } from '@/lib/v3/plan/duration';
import { applySectionChange } from '@/server-actions/v3/plan/applySectionChange';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { ada, ben, benSaves, id, rock, seed, SERVICE, signIn, snapshot, versions } from '../../../../../tests/integration/save-cancel-542/server/world';
import type { SeedRow } from '../../../../../tests/integration/sections255/rock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../../../../../tests/integration/save-cancel-542/server/world').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({ fetchAllRunsheetChannels: jest.fn(async () => []) }));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/sections/sheet/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/20',
}));

configure({ asyncUtilTimeout: 5000 });

const originalEnv = { ...process.env };
const originalFetch = global.fetch;

/** Minutes and seconds that only the stored number holds. */
const LONG = 15 + 37 / 60;
/** An activity with two songs that have no time, one with minutes of its own, and a section with a set time. */
const ROWS: SeedRow[] = [
  { title: 'Countdown', minutes: 10 },
  { title: 'Worship', minutes: LONG },
  { title: 'Song One', minutes: 0 },
  { title: 'Song Two', minutes: 0 },
  { title: 'Message', minutes: 35 },
  { title: 'Response', minutes: 0, section: 'length:20' },
  { title: 'Prayer', minutes: 12 },
];
const [WORSHIP, SONG_TWO, MESSAGE, RESPONSE] = [id(2), id(4), id(5), id(6)];

function runsheet({ sectionField = true } = {}) {
  seed();
  rock.reset({ sectionField });
  rock.seed(SERVICE, 'MNL Sunday Service // March 7, 2027 // 11AM', sectionField ? ROWS : ROWS.map(({ title, minutes }) => ({ title, minutes })));
  rock.set(WORSHIP, 'DURATION', durationToStored(LONG));
  rock.set(WORSHIP, 'PLATFORM', 'Jo Leader');
}

beforeEach(() => {
  runsheet();
  signIn(ada);
  window.history.replaceState(null, '', '/services/20');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // jsdom has no AbortSignal.timeout; the store client asks for one.
  AbortSignal.timeout ??= () => new AbortController().signal;
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  cleanup();
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 120)));

async function screenOf() {
  const read = await getServicePlan(SERVICE);
  if (!read.success) throw new Error(read.error);
  return (
    <ConnectedWorkspace
      plan={read.plan}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2027-03-07', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
    />
  );
}

/** Opens the runsheet on the Table. `reload` reads it again, as a later read of the page does. */
async function openTable() {
  const view = render(await screenOf());
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  await settle();
  return {
    reload: async () => {
      view.rerender(await screenOf());
      await settle();
    },
  };
}

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const rowNamed = (name: string) => [...grid().querySelectorAll<HTMLElement>('tbody tr[data-row]')].find((tr) => tr.querySelector('textarea')!.value === name)!;
const headings = () => [...grid().querySelectorAll<HTMLElement>('tbody tr.v3-bk-sec:not(.v3-dm-deleted) textarea')].map((box) => (box as HTMLTextAreaElement).value);
const minutes = (name: string) => within(grid()).getByRole('textbox', { name: `Duration, ${name}` }) as HTMLInputElement;
const message = () => document.querySelector('.v3-dbar-msg')?.textContent ?? '';
const toast = () => document.querySelector('.v3-toast')?.textContent ?? '';

async function rowAction(name: string, action: string) {
  fireEvent.contextMenu(rowNamed(name).querySelector('th')!);
  fireEvent.click(screen.getByRole('button', { name: action }));
  await settle();
}
/** Convert to section as the sheet offers it. */
async function convert(name: string) {
  await rowAction(name, 'Convert to section');
  const sheet = screen.getByRole('dialog', { name: 'Convert to section' });
  await act(async () => void fireEvent.click(within(sheet).getByRole('button', { name: 'Done' })));
  await settle();
}
async function typeMinutes(name: string, value: string) {
  const box = minutes(name);
  const cell = box.closest<HTMLElement>('td')!;
  act(() => cell.focus());
  fireEvent.keyDown(cell, { key: 'F2' });
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await settle();
}
async function save() {
  await act(async () => void fireEvent.click(within(document.querySelector<HTMLElement>('.v3-dbar')!).getByRole('button', { name: 'Save' })));
  await settle();
}
async function step(name: 'Undo' | 'Redo') {
  const button = document.querySelector<HTMLButtonElement>(`.v3-wsbar-tools button[aria-label="${name}"], .v3-bk-grid button[aria-label="${name}"]`)!;
  expect(button).toBeEnabled();
  await act(async () => void fireEvent.click(button));
  await settle();
}

/** The Save wrote nothing and asks which value stays, naming what the other person did. */
function asks(theirs = 'Ben Other saved') {
  expect(message()).toContain('to review');
  expect(screen.getByRole('dialog')).toHaveTextContent(theirs);
}

describe('one Undo after the Table saved a section change', () => {
  it.each([
    ['with its songs and the next section', 'Worship'],
    ['alone, before a section', 'Message'],
  ])('1: takes a conversion %s back whole, to the exact minutes', async (_case, name) => {
    await openTable();
    const before = snapshot();
    await convert(name);
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).not.toEqual(before);

    await step('Undo');
    expect(headings()).toEqual(['Response']);
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).toEqual(before);
  });

  it('2: gives a heading and its set time back after Convert to activity', async () => {
    await openTable();
    const before = snapshot();
    await rowAction('Response', 'Convert to activity');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(rock.value(RESPONSE, 'SECTION') || '').toBe('');

    await step('Undo');
    expect(headings()).toEqual(['Response']);
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).toEqual(before);
  });

  /*
   * 3, ordinary rows. Already covered: Undo after a Table Save becomes a draft change, and can be stepped again
   * after that draft is stepped back or cancelled (workspace/__tests__/tableDraft.test.tsx); Cancel drops section
   * and other changes (tableSections.test.tsx); Cards stores one step per field (sharedHistory.editor.test.tsx).
   * Missing was the stored values after Save, Undo, Save, with and without the Section field.
   */
  it.each([
    ['with', true],
    ['without', false],
  ])('3: puts an ordinary duration back as it was, on a runsheet %s the Section field', async (_case, sectionField) => {
    runsheet({ sectionField });
    await openTable();
    const before = snapshot();
    await typeMinutes('Message', '40');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));

    await step('Undo');
    expect(minutes('Message').value).toBe('35');
    expect(message()).toContain('1 change not saved');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).toEqual(before);
  });

  it('4: skips a conversion whole, in the words of an ordinary row, when a later read shows a change to it', async () => {
    const view = await openTable();
    await typeMinutes('Prayer', '14');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    await benSaves(id(7), 'DURATION', '16');
    await view.reload();
    await step('Undo');
    expect(toast()).toContain('Skipped "Prayer" (Duration): it was changed since.');
    cleanup();

    runsheet();
    const again = await openTable();
    await convert('Worship');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    // One cell of the several the conversion wrote.
    await benSaves(SONG_TWO, 'DURATION', '9');
    await again.reload();
    const theirs = snapshot();
    await step('Undo');
    expect(toast()).toContain('Skipped "Worship": it was changed since.');
    expect(message()).not.toContain('not saved');
    expect(snapshot()).toEqual(theirs);
  });

  it('4: writes over nothing when the change was not read yet: the Save asks first, as for an ordinary row', async () => {
    await openTable();
    await typeMinutes('Prayer', '14');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    await benSaves(id(7), 'DURATION', '16');
    await step('Undo');
    await save();
    asks();
    expect(rock.value(id(7), 'DURATION')).toBe('16');
    cleanup();

    runsheet();
    await openTable();
    await convert('Worship');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    await benSaves(SONG_TWO, 'DURATION', '9');
    const theirs = snapshot();

    await step('Undo');
    await save();
    asks();
    expect(snapshot()).toEqual(theirs);
  });

  const added = () => rock.rows(SERVICE).filter((row) => row.Title === 'After Worship');
  /** Another person gives the converted row a new set time, through the app. */
  async function benRetimes() {
    signIn(ben);
    const baseValue = rock.value(WORSHIP, 'SECTION')!;
    const result = await applySectionChange({ channelId: SERVICE, requestKey: 'ben-1', fields: [{ itemId: WORSHIP, field: 'SECTION', baseValue, value: 'length:30' }] });
    expect(result.status).toBe('saved');
    signIn(ada);
  }
  /** Converts Worship, which adds a heading under its songs, and saves. */
  async function saveConversion() {
    const view = await openTable();
    await convert('Worship');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(added()).toHaveLength(1);
    return view;
  }

  it('6: removes the following heading the conversion made, with the same one Undo', async () => {
    await saveConversion();
    await step('Undo');
    expect(rowNamed('After Worship')).toHaveClass('v3-dm-deleted');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(added()).toHaveLength(0);
    expect(rock.value(WORSHIP, 'SECTION') || '').toBe('');
  });

  it.each([
    ['a later read shows', true],
    ['not read yet', false],
  ])('6: stops with that heading and the row untouched when someone else changed the row after the Save (%s)', async (_case, read) => {
    const view = await saveConversion();
    await benRetimes();
    const theirs = snapshot();
    if (read) await view.reload();

    await step('Undo');
    if (read) {
      expect(toast()).toContain('Skipped "Worship": it was changed since.');
      expect(rowNamed('After Worship')).not.toHaveClass('v3-dm-deleted');
      expect(message()).not.toContain('not saved');
    } else {
      await save();
      asks();
    }
    expect(snapshot()).toEqual(theirs);
    expect(added()).toHaveLength(1);
    expect(rock.value(WORSHIP, 'SECTION')).toBe('length:30');
  });

  /** Another person renames the heading the conversion added. Its id. */
  async function benRenames() {
    const headingId = added()[0].Id;
    await benSaves(headingId, 'ACTIVITYTITLE', 'Ben was here');
    return headingId;
  }

  it.each([
    ['the Table, after a later read shows it', 'Table', true],
    ['the Table, before it is read', 'Table', false],
    ['Cards, after a later read shows it', 'Cards', true],
  ])('6: keeps the added heading and the row when someone else renamed the heading (%s)', async (_case, screenName, read) => {
    const view = await saveConversion();
    // The app reads the plan again after a Save: that read is how the added heading looks as made.
    await view.reload();
    const headingId = await benRenames();
    const theirs = snapshot();
    if (read) await view.reload();
    if (screenName === 'Cards') {
      fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
      await settle();
    }

    await step('Undo');
    if (read) {
      expect(toast()).toContain('Skipped "Worship": it was changed since.');
    } else {
      await save();
      asks('Ben Other changed Title');
    }
    expect(snapshot()).toEqual(theirs);
    expect(rock.items.get(headingId)?.Title).toBe('Ben was here');
  });

  /** The same heading, given a set time by another person. */
  async function benTimes() {
    const headingId = added()[0].Id;
    await benSaves(headingId, 'SECTION', 'length:9');
    return headingId;
  }
  async function toCards() {
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    await settle();
  }

  // Issue 564: nothing on screen shows the change, so only the server can refuse.
  it.each([
    ['renamed', benRenames],
    ['gave a set time to', benTimes],
  ])('9: Undo in Cards keeps the added heading someone else %s, before it is read, and says so', async (_case, benChanges) => {
    await saveConversion();
    await toCards();
    await benChanges();
    const theirs = snapshot();
    const stored = versions.length;

    await step('Undo');

    expect(toast()).toContain('Skipped "Worship": it was changed since.');
    expect(snapshot()).toEqual(theirs);
    expect(versions).toHaveLength(stored);
  });

  it.each([
    ['renamed, before it is read', benRenames, 'Cards', false],
    ['gave a set time to, before it is read', benTimes, 'Cards', false],
    ['renamed, after a later read shows it', benRenames, 'Cards', true],
    ['renamed, after a later read shows it', benRenames, 'Table', true],
    ['gave a set time to, after a later read shows it', benTimes, 'Table', true],
  ])('9: Undo keeps a heading Redo made again that someone else %s', async (_case, benChanges, screenName, read) => {
    const view = await saveConversion();
    await toCards();
    await step('Undo');
    await step('Redo');
    expect(added()).toHaveLength(1);
    await benChanges();
    const theirs = snapshot();
    if (read) await view.reload();
    if (screenName === 'Table') {
      fireEvent.click(screen.getByRole('button', { name: 'Table' }));
      await settle();
    }

    await step('Undo');

    expect(toast()).toContain('Skipped "Worship": it was changed since.');
    expect(message()).not.toContain('not saved');
    expect(snapshot()).toEqual(theirs);
  });

  it('9: Undo, Redo and Undo in Cards leave the runsheet as it was when nobody changed the heading', async () => {
    const view = await openTable();
    const before = snapshot();
    await convert('Worship');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    await toCards();
    await step('Undo');
    await step('Redo');
    await view.reload();
    await step('Undo');
    expect(snapshot()).toEqual(before);
  });

  it('6: still takes the heading out after a later read that changed nothing', async () => {
    const view = await openTable();
    const before = snapshot();
    await convert('Worship');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    await view.reload();

    await step('Undo');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).toEqual(before);
  });

  it('6: takes the row back when someone else has already deleted the added heading', async () => {
    const view = await openTable();
    const before = snapshot();
    await convert('Worship');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    await rock.delete(`/ContentChannelItems/${added()[0].Id}`);
    await view.reload();

    await step('Undo');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).toEqual(before);
  });

  it('7: takes the Undo back the same way once it is saved too', async () => {
    await saveConversion();
    const converted = snapshot();
    await step('Undo');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(added()).toHaveLength(0);

    await step('Undo');
    expect(headings()).toEqual(['Worship', 'After Worship', 'Response']);
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).toEqual(converted);
  });

  it('8: takes back, with one Undo, a heading made an activity together with the minutes then typed on it', async () => {
    await openTable();
    const before = snapshot();
    await rowAction('Response', 'Convert to activity');
    await typeMinutes('Response', '7');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(rock.value(RESPONSE, 'DURATION')).toBe('7');

    await step('Undo');
    expect(headings()).toEqual(['Response']);
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    expect(snapshot()).toEqual(before);
    expect(toast()).not.toContain('Skipped');
  });

  it('5: converts again whole with Redo, after an Undo that sends from Cards', async () => {
    await openTable();
    const before = snapshot();
    await convert('Worship');
    await save();
    await waitFor(() => expect(message()).toBe('Saved'));
    const converted = snapshot();
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    await settle();
    const stored = versions.length;

    await step('Undo');
    expect(snapshot()).toEqual(before);
    expect(versions).toHaveLength(stored + 1);
    await step('Redo');
    expect(snapshot()).toEqual(converted);
    expect(rock.rows(SERVICE).filter((row) => row.Title === 'After Worship')).toHaveLength(1);
    expect(rock.value(MESSAGE, 'SECTION') || '').toBe('');
  });
});
