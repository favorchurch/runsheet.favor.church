/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { masterTemplateName } from '@/lib/runsheetTemplate';
import { Menu } from '@/v3/ui';
import { ACT } from '@/v3/workspace/fixtures/data';
import { CopyFromSheet } from '../../CopyFromSheet';
import { copyFromServer, COPY_SOURCES, fromPlan, herePlan, OUTDATED, ROWS_CHANGED, type CopyFromServer } from '../../fixtures/copyFromServer';
import { COPY_FROM, inSheet, press, pressButton, settle, sheet, tick } from '../../fixtures/copyFromHarness';
import { FIXTURE_NOW, fixtureServiceApi } from '../../fixtures/data';
import { ServiceActionsHost, type ServiceActionsHostProps } from '../../ServiceActions';

/* Issue 543, part A: the menu entry and the three steps of "Copy rows from another service". */

beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

function menu(over: Partial<ServiceActionsHostProps> = {}) {
  const props: Omit<ServiceActionsHostProps, 'children'> = { plan: herePlan(), api: copyFromServer().api, now: FIXTURE_NOW, ...over };
  render(<ServiceActionsHost {...props}>{(parts): ReactNode => <Menu label="Service menu" trigger="Menu" items={parts.moreItems} />}</ServiceActionsHost>);
  fireEvent.click(screen.getByRole('button', { name: 'Service menu' }));
  return screen.getAllByRole('menuitem').map((item) => item.textContent);
}

describe('the menu entry', () => {
  it('stands right under "Copy rows to another service" and opens the sheet', async () => {
    const names = menu();
    expect(names[names.indexOf('Copy rows to another service') + 1]).toBe(COPY_FROM);
    await press(screen.getByRole('menuitem', { name: COPY_FROM }));
    await inSheet().findByRole('heading', { name: 'Same day' });
  });

  it.each([
    ['for someone who cannot edit', { plan: herePlan(false) }],
    ['on a Global runsheet', { plan: { ...herePlan(), name: 'Global Prayer Night // December 13, 2026 // 6PM' } }],
    ['on a template', { plan: { ...herePlan(), name: masterTemplateName('MNL') } }],
    ['reading a running service', { readFirst: true }],
    ['where the server has no copying in', { api: fixtureServiceApi() }],
  ])('is absent %s', (_when, over) => {
    expect(menu(over).join()).not.toContain(COPY_FROM);
  });

  it.each([
    ['Save first', 'while changes wait for Save', { unsaved: true }],
    ['Needs a connection', 'offline', { offline: true }],
    ['Needs a connection', 'offline with changes waiting', { offline: true, unsaved: true }],
  ])('is off with "%s" %s', async (words, _when, over) => {
    expect(menu(over)).toContain(`${COPY_FROM} ${words}`);
    const entry = screen.getByRole('menuitem', { name: `${COPY_FROM} ${words}` });
    expect(entry).toHaveAttribute('aria-disabled', 'true');
    await press(entry);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

function open(server: CopyFromServer = copyFromServer(), over: Partial<Parameters<typeof CopyFromSheet>[0]> = {}) {
  const onCopied = jest.fn();
  const onClose = jest.fn();
  const apply = jest.spyOn(server.api, 'applyCopyFrom');
  const view = (more: Partial<Parameters<typeof CopyFromSheet>[0]> = {}) => (
    <CopyFromSheet plan={server.plan()} api={server.api} now={FIXTURE_NOW} onCopied={onCopied} onClose={onClose} {...over} {...more} />
  );
  const { rerender, unmount } = render(view());
  return { server, onCopied, onClose, apply, unmount, again: (more: Partial<Parameters<typeof CopyFromSheet>[0]>) => rerender(view(more)) };
}

const pickSource = async () => {
  await press(await inSheet().findByRole('button', { name: /9:00 AM · Sun 6 Dec/ }));
  await inSheet().findByRole('checkbox', { name: /All 15 rows/ });
};
const toReview = async (rows: readonly string[]) => {
  await pickSource();
  for (const row of rows) await tick(new RegExp(`#\\d+ ${row}`));
  await pressButton('Preview copy');
};
const SIX = ['Fast Songs', 'Slow Songs', 'Baptism Video', 'Prayer for Families', 'Sermon', 'Wrap-up'];
const count = () => sheet().querySelector('.v3-act-cf-sum')!.textContent;
const item = (title: string) => inSheet().getByText(title, { selector: 'b' }).closest('li') as HTMLElement;

describe('choosing the service', () => {
  it('lists the same day, what is coming up and the past from the latest, six of it at first', async () => {
    open();
    await inSheet().findByRole('heading', { name: 'Same day' });
    const group = (name: string) => within(inSheet().getByRole('heading', { name }).closest('section')!).getAllByRole('button').map((button) => button.textContent);
    expect(group('Same day')).toEqual(['Sunday Service · 11:00 AM · today', 'Sunday Service · 4:00 PM · today']);
    expect(group('Coming up').map((words) => words!.split(' · ').pop())).toEqual(['Wed 16 Dec', 'Sun 20 Dec', 'Thu 24 Dec']);
    expect(group('Earlier')).toHaveLength(7);
    expect(group('Earlier')[0]).toBe('Presence · 7:00 PM · Wed 9 Dec');
    expect(group('Earlier').at(-1)).toBe('Show 3 more');
    await pressButton('Show 3 more');
    expect(group('Earlier')).toHaveLength(9);
    expect(COPY_SOURCES).toHaveLength(14);
  });

  it('says when services or the rows cannot be loaded, and tries again', async () => {
    const server = copyFromServer();
    const list = jest.spyOn(server.api, 'listCopySources').mockResolvedValueOnce({ success: false, error: 'no' });
    const rows = jest.spyOn(server.api, 'loadCopySource').mockResolvedValueOnce({ success: false, error: 'no' });
    open(server);
    expect(await inSheet().findByText('Could not load services.')).toBeInTheDocument();
    await pressButton('Try again');
    await press(await inSheet().findByRole('button', { name: /9:00 AM · Sun 6 Dec/ }));
    expect(await inSheet().findByText('Could not load this service.')).toBeInTheDocument();
    expect(inSheet().getByRole('button', { name: 'Preview copy' })).toBeDisabled();
    await pressButton('Try again');
    await inSheet().findByRole('checkbox', { name: /All 15 rows/ });
    expect([list.mock.calls.length, rows.mock.calls.length]).toEqual([2, 2]);
  });

  it('says when there is no other service', async () => {
    open(copyFromServer({ sources: [] }));
    expect(await inSheet().findByText('There is no other service to copy from.')).toBeInTheDocument();
  });
});

describe('choosing the rows', () => {
  it('shows each row with its length and song title, and leaves people off', async () => {
    const server = copyFromServer();
    const preview = jest.spyOn(server.api, 'previewCopyFrom');
    open(server);
    await pickSource();
    expect(inSheet().getByRole('checkbox', { name: '#6 Fast Songs 15 min · Morning Mercies' })).not.toBeChecked();
    expect(inSheet().getByRole('checkbox', { name: /Include people assignments/ })).not.toBeChecked();
    expect(inSheet().getByRole('button', { name: 'Preview copy' })).toBeDisabled();
    await tick(/#6 Fast Songs/);
    await pressButton('Preview copy');
    expect(preview).toHaveBeenLastCalledWith({ sourceId: 2280, targetId: 2291, itemIds: [ACT.fastSongs], includePeople: false });
    await pressButton('Back');
    await tick(/Include people assignments/);
    await pressButton('Preview copy');
    expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ includePeople: true }));
  });

  it('shows a song by its number when its title cannot be loaded', async () => {
    const server = copyFromServer();
    server.api.loadSong = async () => ({ success: false, song: null });
    open(server);
    await pickSource();
    expect(inSheet().getByRole('checkbox', { name: '#6 Fast Songs 15 min · Song #7' })).toBeInTheDocument();
  });
});

describe('where the rows land', () => {
  it('says every row\'s place and time here, with songs by title', async () => {
    open();
    await toReview(SIX);
    expect(within(item('Fast Songs')).getByText('Row 6, 9:00 AM')).toBeInTheDocument();
    expect(within(item('Baptism Video')).getByText('Row 14, starts 10:46 AM')).toBeInTheDocument();
    expect(within(item('Prayer for Families')).getByText('Row 15, starts 10:50 AM')).toBeInTheDocument();
    for (const row of inSheet().getAllByRole('listitem')) expect(row).toHaveTextContent(/Row \d+, /);
    expect(within(item('Fast Songs')).getByText('Song: Blank → Morning Mercies')).toBeInTheDocument();
    expect(within(item('Slow Songs')).getByText('Steadfast → Anchor of My Soul')).toBeInTheDocument();
    expect(sheet().textContent).not.toMatch(/Song #/);
  });

  it('counts every chosen row once, and counts again as a replacement is ticked (S1)', async () => {
    open();
    await toReview(SIX);
    expect(count()).toBe('2 new, 1 updated, 3 kept as they are');
    await tick(/Replace Song/);
    expect(count()).toBe('2 new, 2 updated, 2 kept as they are');
    await tick(/Replace Duration/);
    expect(count()).toBe('2 new, 3 updated, 1 kept as it is');
    await tick(/Replace Song/);
    expect(count()).toBe('2 new, 2 updated, 2 kept as they are');
  });

  it.each([
    ['one row', ['Sermon']],
    ['the five of the pictures', SIX.slice(0, 5)],
    ['those and Wrap-up', SIX],
    ['every row', null],
  ])('new, updated and kept add up to the rows ticked: %s', async (_which, rows) => {
    const server = copyFromServer();
    const preview = jest.spyOn(server.api, 'previewCopyFrom');
    open(server);
    await pickSource();
    if (rows) for (const row of rows) await tick(new RegExp(`#\\d+ ${row}`));
    else await tick(/All 15 rows/);
    const ticked = rows?.length ?? 15;
    expect(inSheet().getByText(`Rows (${ticked} selected)`)).toBeInTheDocument();
    await pressButton('Preview copy');
    expect(preview.mock.calls[0][0].itemIds).toHaveLength(ticked);
    const total = () => (count()!.match(/\d+/g) ?? []).reduce((sum, part) => sum + Number(part), 0);
    expect(total()).toBe(ticked);
    // Ticking a replacement moves a row from kept to updated, never counts it twice.
    for (const box of inSheet().queryAllByRole('checkbox', { name: /^Replace / })) {
      await press(box);
      expect(total()).toBe(ticked);
    }
  });

  it('adds a heading once a ticked replacement makes room for its set end', async () => {
    const here = { ...herePlan(), sectionsEnabled: true as const };
    const from = (channelId: number) => {
      const plan = fromPlan(channelId);
      const last = plan.activities.at(-1)!;
      const heading = { ...last, id: 950, title: 'Response', titleText: 'Response', durationMinutes: 0, section: { kind: 'end' as const, minutes: 165 }, fields: { TITLE: 'Response', DURATION: '0', SECTION: 'end:165' } };
      return { ...plan, sectionsEnabled: true as const, activities: [...plan.activities, heading] };
    };
    open(copyFromServer({ here, from }));
    await press(await inSheet().findByRole('button', { name: /9:00 AM · Sun 6 Dec/ }));
    await tick(/#\d+ Sermon/);
    await tick(/#\d+ Response/);
    await pressButton('Preview copy');
    expect(within(item('Response')).getByText('Not copied')).toBeInTheDocument();
    expect(item('Response')).toHaveTextContent('would end at or before it starts');
    expect(item('Response')).not.toHaveTextContent(/Row \d+/);
    expect(count()).toBe('2 kept as they are');
    expect(inSheet().getByRole('button', { name: 'Copy rows' })).toBeDisabled();
    await tick(/Replace Duration/);
    expect(within(item('Response')).getByText('Add')).toBeInTheDocument();
    expect(within(item('Response')).getByText('Row 14, starts 10:43 AM')).toBeInTheDocument();
    expect(item('Response')).not.toHaveTextContent('would end');
    expect(count()).toBe('1 new, 1 updated');
  });

  it('says on a running service that everyone sees the rows at once', async () => {
    open(copyFromServer(), { live: true });
    await toReview(['Fast Songs']);
    expect(inSheet().getByText('This service is live. Everyone sees the copied rows at once.')).toBeInTheDocument();
  });
});

describe('before the last press', () => {
  it.each([
    ['at the services', async () => void (await inSheet().findByRole('heading', { name: 'Same day' }))],
    ['at the rows', async () => void (await pickSource())],
    ['at the preview', () => toReview(SIX)],
  ])('leaving %s writes nothing', async (_where, reach) => {
    const { server, apply, onClose, onCopied } = open();
    await reach();
    if (screen.queryByRole('checkbox', { name: /Replace Song/ })) await tick(/Replace Song/);
    await press(inSheet().getAllByRole('button', { name: 'Close' })[0]);
    expect(onClose).toHaveBeenCalledWith(undefined);
    expect(apply).not.toHaveBeenCalled();
    expect(onCopied).not.toHaveBeenCalled();
    expect(server.writes).toEqual([]);
  });

  it('asks for a new preview when this runsheet changed since, and copies from that one', async () => {
    const { server, onClose } = open();
    await toReview(['Fast Songs']);
    server.elsewhere(ACT.sermon, { DURATION: '50' });
    await pressButton('Copy rows');
    await settle();
    expect(inSheet().getByRole('alert')).toHaveTextContent(OUTDATED);
    expect(server.writes).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
    expect(inSheet().queryByRole('button', { name: 'Copy rows' })).not.toBeInTheDocument();
    await pressButton('Preview copy');
    await pressButton('Copy rows');
    await settle();
    expect(onClose).toHaveBeenCalledWith('1 updated.');
  });

  it.each([
    ['the last press', 'Copy rows', OUTDATED],
    ['the preview', 'Preview copy', ROWS_CHANGED],
  ])('reads the rows again when a ticked one has gone by %s, and previews the rest', async (_when, button, said) => {
    let gone = false;
    const from = (channelId: number) => {
      const plan = fromPlan(channelId);
      return gone ? { ...plan, activities: plan.activities.filter((row) => row.id !== ACT.sermon) } : plan;
    };
    const { server } = open(copyFromServer({ from }));
    await pickSource();
    for (const row of ['Fast Songs', 'Sermon']) await tick(new RegExp(`#\\d+ ${row}`));
    if (button === 'Copy rows') await pressButton('Preview copy');
    gone = true;
    await pressButton(button);
    await settle();
    expect(inSheet().getByRole('alert')).toHaveTextContent(said);
    expect(inSheet().getByText('Rows (1 selected)')).toBeInTheDocument();
    expect(inSheet().queryByRole('checkbox', { name: /Sermon/ })).not.toBeInTheDocument();
    await pressButton('Preview copy');
    await pressButton('Copy rows');
    await settle();
    expect(server.writes).toEqual(['update Fast Songs']);
  });

  it('asks for a new preview when the other runsheet changed since', async () => {
    let minutes = 4;
    const from = (channelId: number) => {
      const plan = fromPlan(channelId);
      return { ...plan, activities: plan.activities.map((row) => (row.id === 900 ? { ...row, durationMinutes: minutes, fields: { ...row.fields, DURATION: String(minutes) } } : row)) };
    };
    const { server } = open(copyFromServer({ from }));
    await toReview(['Baptism Video']);
    minutes = 6;
    await pressButton('Copy rows');
    await settle();
    expect(inSheet().getByRole('alert')).toHaveTextContent(OUTDATED);
    expect(server.writes).toEqual([]);
  });

  it('writes nothing offline', async () => {
    const { apply, again } = open();
    await toReview(['Fast Songs']);
    again({ offline: true });
    expect(count()).toBe('Needs a connection');
    expect(inSheet().getByRole('button', { name: 'Copy rows' })).toBeDisabled();
    await press(inSheet().getByRole('button', { name: 'Copy rows' }));
    expect(apply).not.toHaveBeenCalled();
  });
});

describe('each step', () => {
  const scroller = () => sheet().querySelector('.v3-sheet-b') as HTMLElement;

  it('starts at its top with the keyboard on its first button', async () => {
    open(copyFromServer({ failOn: 'Fast Songs' }));
    const button = (name: string) => inSheet().getByRole('button', { name });
    await pickSource();
    expect(button('Back')).toHaveFocus();
    await tick(/#6 Fast Songs/);
    scroller().scrollTop = 400;
    button('Preview copy').focus();
    await pressButton('Preview copy');
    expect(button('Back')).toHaveFocus();
    expect(scroller().scrollTop).toBe(0);
    button('Copy rows').focus();
    await pressButton('Copy rows');
    await settle();
    // The x in the header is a "Close" too.
    expect(inSheet().getByText('Close', { selector: '.v3-sheet-f button' })).toHaveFocus();
  });
});

describe('the last press', () => {
  it('sends the ticked replacements once, stays open until the answer, and hands on what was written', async () => {
    const server = copyFromServer();
    const answer = server.api.applyCopyFrom;
    let release = () => {};
    server.api.applyCopyFrom = async (input) => {
      await new Promise<void>((resolve) => (release = resolve));
      return answer(input);
    };
    const { apply, onClose, onCopied } = open(server);
    await toReview(SIX);
    await tick(/Replace Duration/);
    await pressButton('Copy rows');
    const copying = inSheet().getByRole('button', { name: /Copying/ });
    await press(copying);
    expect(inSheet().getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(inSheet().getAllByRole('button', { name: 'Close' })[0]).toBeDisabled();
    fireEvent.keyDown(sheet(), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => release());
    await settle();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][0].replaceFields).toEqual([`${ACT.sermon}:DURATION`]);
    expect(onCopied).toHaveBeenCalledWith({
      addedItemIds: [5000, 5001],
      updatedRows: [
        { itemId: ACT.fastSongs, fields: [{ key: 'SONGITEMID', before: '', now: '7' }] },
        { itemId: ACT.sermon, fields: [{ key: 'DURATION', before: '45', now: '42' }] },
      ],
      planned: expect.any(Array),
    });
    expect(onClose).toHaveBeenCalledWith('2 added at the end, 2 updated.');
  });

  it('says what did not go in when the copy stops part way', async () => {
    const { onClose } = open(copyFromServer({ failOn: 'Fast Songs' }));
    await toReview(['Fast Songs']);
    await pressButton('Copy rows');
    await settle();
    expect(inSheet().getByRole('status')).toHaveTextContent('Not everything was copied. No rows are in.');
    expect(inSheet().getByRole('status')).toHaveTextContent('Fast Songs: Rock stopped answering.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says it cannot confirm the copy when no answer comes, and has the runsheet read again', async () => {
    const server = copyFromServer();
    server.api.applyCopyFrom = async () => {
      throw new Error('offline');
    };
    const { onClose, onCopied } = open(server);
    await toReview(['Fast Songs']);
    await pressButton('Copy rows');
    await settle();
    expect(inSheet().getByRole('alert')).toHaveTextContent('Could not confirm what was copied.');
    expect(onCopied).toHaveBeenCalledWith({ addedItemIds: [], updatedRows: [], planned: expect.any(Array) });
    expect(onClose).not.toHaveBeenCalled();
  });
});
