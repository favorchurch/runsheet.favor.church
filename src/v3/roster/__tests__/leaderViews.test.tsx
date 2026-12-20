/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { LeaderReadResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { assignment, FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { fixtureGrid, fixtureLoaders, fixtureScope, LEADER_TODAY, personIdOf, PRODUCTION } from '../leader/fixtureData';
import type { LeaderInitial, LeaderLoaders, OnLeaderEdit } from '../leader/types';
import { breakAtSlashes } from '../leader/LeaderViews';
import { ROSTER_SUB, RosterScreen, type RosterScreenProps } from '../RosterScreen';

function renderLeader({
  initial,
  loaders = fixtureLoaders(),
  onEdit = jest.fn(),
  online = true,
  edit = true,
  scope = { ok: true as const, data: fixtureScope() },
  roster,
  data = { state: 'ready', assignments: volunteerAssignments() },
}: {
  initial?: LeaderInitial;
  loaders?: LeaderLoaders;
  onEdit?: OnLeaderEdit;
  online?: boolean;
  edit?: boolean;
  scope?: NonNullable<RosterScreenProps['leader']>['scope'];
  roster?: RosterScreenProps['initial'];
  data?: RosterScreenProps['data'];
} = {}) {
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={data}
      respond={fixtureRespond}
      online={online}
      initial={roster}
      leader={{ scope, loaders, onEdit: edit ? onEdit : undefined, homeCampus: 'MNL', today: LEADER_TODAY, initial }}
    />,
  );
  return { onEdit, loaders };
}

const settle = () => act(async () => undefined);

// Issue 358: the tab lives in the address, so every test starts on a plain /roster.
beforeEach(() => window.history.replaceState(null, '', '/roster'));
const tab = (name: string) => within(screen.getByRole('group', { name: 'Roster views' })).getByRole('button', { name });

describe('Roster for volunteers', () => {
  it('shows My roster alone, with its sub line, when the person leads no team', async () => {
    renderLeader({ scope: { ok: true, data: { ...fixtureScope([]), isLeader: false } } });
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
    expect(screen.getByText(ROSTER_SUB)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Campus:/ })).not.toBeInTheDocument();
  });

  it('shows My roster alone when the leader read fails', async () => {
    renderLeader({ scope: { ok: false, kind: 'read-failed', error: 'x' } });
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
  });
});

describe('Roster for leaders', () => {
  it('waits for a streamed scope before showing the leader views', async () => {
    renderLeader({ scope: Promise.resolve({ ok: true as const, data: fixtureScope() }) });
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
    await settle();
    expect(screen.getByRole('group', { name: 'Roster views' })).toBeInTheDocument();
  });

  it('shows My roster alone when the streamed scope read rejects', async () => {
    renderLeader({ scope: Promise.reject(new Error('down')) });
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
    expect(screen.getByText(ROSTER_SUB)).toBeInTheDocument();
  });

  it('scopes My roster to the chosen campus and clears the personal filters on a switch', async () => {
    const brisbane = assignment({ attendanceId: 501, date: '2026-12-27', service: 'Brisbane Sunday', startTime: '10:00', role: 'Usher', team: 'Welcome', campus: 'BNE' });
    renderLeader({
      data: { state: 'ready', assignments: [...volunteerAssignments(), brisbane] },
      roster: { filter: { status: 'all', day: '2026-12-18' } },
    });
    await settle();
    expect(screen.getByRole('button', { name: /clear day/ })).toBeInTheDocument();
    expect(screen.queryByText(/Brisbane Sunday/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    await settle();
    expect(screen.queryByRole('button', { name: /clear day/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Brisbane Sunday/)).toBeInTheDocument();
    expect(screen.queryByText(/Favor Youth Night/)).not.toBeInTheDocument();
  });

  it('keeps the team workspace when the personal roster read failed', async () => {
    renderLeader({ initial: { view: 'team' }, data: { state: 'error' } });
    await settle();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByText(/Your roster/)).not.toBeInTheDocument();
  });

  it('resets the date, Past and Edit when the team changes, and reads the new team', async () => {
    const loaders = fixtureLoaders();
    const grid = jest.spyOn(loaders, 'grid');
    renderLeader({ loaders, initial: { view: 'team', start: '2027-01-03', past: true, edit: true } });
    await settle();
    fireEvent.change(screen.getByRole('combobox', { name: 'Team' }), { target: { value: '3' } });
    await settle();
    expect(grid).toHaveBeenLastCalledWith(expect.objectContaining({ groupId: 3 }));
    expect((screen.getByRole('combobox', { name: 'Date' }) as HTMLSelectElement).value).toBe('2026-12-20');
    expect(screen.getByRole('button', { name: 'Past' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Team lead', 'Main doors', 'Balcony', 'Welcome desk']);
  });

  it('keeps Past on offer when a team has only history left', async () => {
    const history = fixtureGrid(PRODUCTION);
    const pastOnly = { ...history, occurrences: history.occurrences.filter((o) => o.date < LEADER_TODAY) };
    renderLeader({ initial: { view: 'team' }, loaders: { grid: () => Promise.resolve({ ok: true, data: pastOnly }) } });
    await settle();
    expect(screen.getByText('No upcoming services')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Date' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Past' }));
    expect(screen.getByText('Sun 13 Dec')).toBeInTheDocument();
  });

  it('opens on My roster with the personal list, and offers Team grid and Member schedule beside it', async () => {
    const loaders = fixtureLoaders();
    const grid = jest.spyOn(loaders, 'grid');
    renderLeader({ loaders });
    await settle();
    const views = screen.getByRole('group', { name: 'Roster views' });
    expect(within(views).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['My roster', 'true'],
      ['Team grid', 'false'],
      ['Member schedule', 'false'],
    ]);
    expect(screen.queryByText(ROSTER_SUB)).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Show' })).toBeInTheDocument();
    // My roster reads no team grid.
    expect(grid).not.toHaveBeenCalled();
  });

  it('draws the Team grid: positions by rows, each date’s services side by side with their gaps', async () => {
    renderLeader({ initial: { view: 'team' } });
    await settle();
    const table = screen.getByRole('table');
    const heads = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads.slice(0, 5)).toEqual(['Position', 'Sun 20 Dec', 'Sun 27 Dec', 'Sun 3 Jan', 'Sun 10 Jan']);
    expect(heads).toContain('9AMSunday AM · 3 gaps');
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual([
      'Director',
      'Camera 1',
      'Camera 2',
      'Screens',
      'Lighting',
      'Audio',
      'Stage manager',
    ]);
    // Sun 13 Dec is history: hidden until Past.
    expect(within(table).queryByText('Sun 13 Dec')).not.toBeInTheDocument();
    expect((screen.getByRole('combobox', { name: 'Date' }) as HTMLSelectElement).value).toBe('2026-12-20');
  });

  it('opens the picker hook from a cell with everyone already in it, and adds rather than replaces', async () => {
    const { onEdit } = renderLeader({ initial: { view: 'team' } });
    await settle();
    const cell = screen.getByRole('button', { name: 'Edit Camera 1, Sun 20 Dec, Sunday AM 9AM, Jun Dela Cruz, Pending; Carlo Mendoza, Accepted' });
    fireEvent.click(cell);
    expect(onEdit).toHaveBeenCalledTimes(1);
    const [target, context] = (onEdit as jest.Mock).mock.calls[0];
    expect(target).toMatchObject({ kind: 'cell', team: { groupId: 1 }, position: { name: 'Camera 1' }, occurrence: { date: '2026-12-20', startTime: '09:00' } });
    expect(target.occupants.map((o: { name: string }) => o.name)).toEqual(['Jun Dela Cruz', 'Carlo Mendoza']);
    expect(context.origin).toBe(cell);
    expect(typeof context.reload).toBe('function');
  });

  it('toggles persistent cues with Edit and Done', async () => {
    renderLeader({ initial: { view: 'team' } });
    await settle();
    expect(screen.queryAllByText('+ Assign')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('+ Assign').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryAllByText('+ Assign')).toHaveLength(0);
  });

  it('keeps past dates muted and read-only, and a new date collapses Past', async () => {
    const { onEdit } = renderLeader({ initial: { view: 'team' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Past' }));
    const past = screen.getByText('Sun 13 Dec').closest('th') as HTMLElement;
    expect(past).toHaveClass('v3-lr-old');
    expect(screen.queryByRole('button', { name: /Sun 13 Dec/ })).not.toBeInTheDocument();
    expect(screen.getAllByText(/· Past$/).length).toBe(3);
    fireEvent.change(screen.getByRole('combobox', { name: 'Date' }), { target: { value: '2027-01-10' } });
    expect(screen.getByRole('button', { name: 'Past' })).toHaveAttribute('aria-expanded', 'false');
    const groups = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(groups.slice(1, 4)).toEqual(['Sun 10 Jan', 'Sun 17 Jan', 'Sun 24 Jan']);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('offers no shortcuts offline and keeps Edit disabled', async () => {
    renderLeader({ initial: { view: 'team' }, online: false });
    await settle();
    expect(screen.queryByRole('button', { name: /^Edit Camera/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
  });

  it('is read-only with no Edit until a picker is wired', async () => {
    renderLeader({ initial: { view: 'team' }, edit: false });
    await settle();
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
    expect(screen.getAllByText('Open').length).toBeGreaterThan(0);
  });

  it('shows the campus switch to a leader of one campus too (A10)', async () => {
    renderLeader({ scope: { ok: true, data: fixtureScope([PRODUCTION]) }, initial: { view: 'team' } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    expect(screen.getAllByRole('menuitemradio').map((i) => i.textContent)).toEqual(['Manila']);
  });

  it('resets team, member, date, Past and Edit when the campus changes', async () => {
    renderLeader({ initial: { view: 'team', start: '2027-01-03', edit: true, past: true } });
    await settle();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    await settle();
    expect(screen.getByRole('button', { name: 'Campus: Brisbane' })).toBeInTheDocument();
    const team = screen.getByRole('combobox', { name: 'Team' }) as HTMLSelectElement;
    expect([...team.options].map((o) => o.text)).toEqual(['Welcome']);
    expect((screen.getByRole('combobox', { name: 'Date' }) as HTMLSelectElement).value).toBe('2026-12-20');
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Past' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toContain('10AMSunday AM · 2 gaps');
  });

  it('reads each team’s grid once across view switches', async () => {
    const loaders = fixtureLoaders();
    const grid = jest.spyOn(loaders, 'grid');
    renderLeader({ loaders, initial: { view: 'team' } });
    await settle();
    fireEvent.click(tab('Member schedule'));
    fireEvent.click(tab('My roster'));
    fireEvent.click(tab('Team grid'));
    await settle();
    expect(grid).toHaveBeenCalledTimes(1);
    expect(grid).toHaveBeenCalledWith({ groupId: 1, from: '2026-11-16', to: '2027-04-18' });
  });

  it('keeps a newer read when an older one lands late', async () => {
    const pending: ((r: LeaderReadResult<TeamGrid>) => void)[] = [];
    const loaders: LeaderLoaders = { grid: () => new Promise((resolve) => pending.push(resolve)) };
    const { onEdit } = renderLeader({ loaders, initial: { view: 'team' } });
    await settle();
    await act(async () => pending[0]({ ok: true, data: fixtureGrid(PRODUCTION) }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit Director/ })[0]);
    // Two reloads through the picker hook's context: the second read lands first.
    const { reload } = (onEdit as jest.Mock).mock.calls[0][1];
    act(() => reload());
    act(() => reload());
    const stale = fixtureGrid(PRODUCTION, { empty: true });
    await act(async () => pending[2]({ ok: true, data: fixtureGrid(PRODUCTION) }));
    await act(async () => pending[1]({ ok: true, data: stale }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByText('No upcoming services')).not.toBeInTheDocument();
  });

  it('shows loading, then the error with Try again, which recovers', async () => {
    renderLeader({ initial: { view: 'team' }, loaders: fixtureLoaders('error') });
    expect(screen.getByRole('status', { name: 'Loading roster' })).toBeInTheDocument();
    await settle();
    expect(screen.getByText('Couldn’t load this roster')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Date' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('names the refused Rock call instead of showing an empty roster', async () => {
    renderLeader({ initial: { view: 'team' }, loaders: fixtureLoaders('refused') });
    await settle();
    expect(screen.getByText('Rock refused this roster')).toBeInTheDocument();
    expect(screen.getByText(/GET \/AttendanceOccurrences/)).toBeInTheDocument();
    expect(screen.queryByText('No upcoming services')).not.toBeInTheDocument();
  });

  it('says so when the team has no upcoming services', async () => {
    renderLeader({ initial: { view: 'team' }, loaders: fixtureLoaders('empty') });
    await settle();
    expect(screen.getByText('No upcoming services')).toBeInTheDocument();
    expect(screen.getByText('Services will appear when scheduled in Rock.')).toBeInTheDocument();
  });

  it('opens My roster filtered to a marked day picked beside the team views', async () => {
    renderLeader({ initial: { view: 'team' } });
    await settle();
    const aside = screen.getByRole('complementary', { name: 'My roster' });
    fireEvent.click(within(aside).getByRole('button', { name: /18 December/ }));
    expect(tab('My roster')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /clear day/ })).toBeInTheDocument();
  });
});

describe('Member schedule', () => {
  it('keeps past dates read-only: no Assign and no duty shortcuts', async () => {
    const { onEdit } = renderLeader({ initial: { view: 'member', personId: personIdOf(0) } });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Past' }));
    const past = screen.getByRole('group', { name: 'Sun 13 Dec' });
    expect(past).toHaveClass('v3-lr-old');
    expect(within(past).queryAllByRole('button')).toHaveLength(0);
    expect(within(past).getAllByText(/Sunday (AM|PM)/).length).toBeGreaterThan(0);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('reads a scheduled guest’s blackouts by their name', async () => {
    const loaders = fixtureLoaders();
    const people = jest.spyOn(loaders, 'people' as never) as unknown as jest.Mock;
    renderLeader({ loaders, initial: { view: 'member', personId: personIdOf(7) } });
    await settle();
    await settle();
    const day = screen.getByRole('group', { name: 'Sun 27 Dec' });
    expect(within(day).getByText('Blackout · Unavailable all day')).toBeInTheDocument();
    expect(people).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-27', query: 'Liza Ramos' }));
    expect(within(screen.getByRole('group', { name: 'Sun 20 Dec' })).queryByText(/Blackout/)).toBeNull();
  });

  it('reads members and blackouts afresh after a confirmed write reloads the grid', async () => {
    const loaders = fixtureLoaders();
    const people = jest.spyOn(loaders, 'people' as never) as unknown as jest.Mock;
    const { onEdit } = renderLeader({ loaders, initial: { view: 'member', personId: personIdOf(0) } });
    await settle();
    await settle();
    const before = people.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    fireEvent.click(within(screen.getByRole('group', { name: 'Sun 20 Dec' })).getAllByRole('button', { name: /Manage/ })[0]);
    await act(async () => (onEdit as jest.Mock).mock.calls[0][1].reload());
    await settle();
    await settle();
    expect(people.mock.calls.length).toBe(before * 2);
  });

  it('says a failed members or blackout read with Try again, which reads them afresh', async () => {
    const base = fixtureLoaders();
    let fail = true;
    const people: LeaderLoaders['people'] = (input) => (fail ? Promise.reject(new Error('offline')) : base.people!(input));
    renderLeader({ loaders: { grid: base.grid, people }, initial: { view: 'member', personId: personIdOf(2) } });
    await settle();
    await settle();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t check members and blackouts');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await settle();
    await settle();
    await settle();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Sun 20 Dec' })).getByText('Blackout · Unavailable all day')).toBeInTheDocument();
  });

  it('starts the member list again at its first person when the team or campus changes', async () => {
    // Tess leads neither list but is in both teams, so only the reset moves the choice off her.
    renderLeader({ initial: { view: 'member', personId: personIdOf(3) } });
    await settle();
    await settle();
    const who = () => (screen.getByRole('combobox', { name: 'Member schedule' }) as HTMLSelectElement).value;
    expect(who()).toBe(String(personIdOf(3)));
    fireEvent.change(screen.getByRole('combobox', { name: 'Team' }), { target: { value: '3' } });
    await settle();
    await settle();
    expect(who()).not.toBe(String(personIdOf(3)));
    expect(who()).toBe((screen.getByRole('combobox', { name: 'Member schedule' }) as HTMLSelectElement).options[0].value);
  });

  it('anchors the members read on the first upcoming date that has a rostered position', async () => {
    const full = fixtureGrid(PRODUCTION);
    const grid = { ...full, occurrences: full.occurrences.map((o) => (o.date === '2026-12-20' ? { ...o, cells: [], gapCount: 0 } : o)) };
    const base = fixtureLoaders();
    const people = jest.fn(base.people!);
    renderLeader({ loaders: { grid: () => Promise.resolve({ ok: true, data: grid }), people }, initial: { view: 'member', personId: personIdOf(2) } });
    await settle();
    await settle();
    expect(people).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-27', query: '' }));
    expect(people).toHaveBeenCalledWith(expect.objectContaining({ date: '2027-01-03', query: '' }));
    expect(people).not.toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-20' }));
  });

  it('asks again for people reads that failed, the next time the view needs them', async () => {
    const base = fixtureLoaders();
    let fail = true;
    const people: LeaderLoaders['people'] = (input) => (fail ? Promise.reject(new Error('offline')) : base.people!(input));
    renderLeader({ loaders: { grid: base.grid, people }, initial: { view: 'member', personId: personIdOf(2) } });
    await settle();
    await settle();
    expect(screen.queryByText('Blackout · Unavailable all day')).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(tab('Team grid'));
    fireEvent.click(tab('Member schedule'));
    await settle();
    await settle();
    expect(within(screen.getByRole('group', { name: 'Sun 20 Dec' })).getByText('Blackout · Unavailable all day')).toBeInTheDocument();
  });

  it('groups a member’s duties by date, with a Not scheduled line for an empty date', async () => {
    renderLeader({ initial: { view: 'member', personId: personIdOf(0) } });
    await settle();
    expect((screen.getByRole('combobox', { name: 'Member schedule' }) as HTMLSelectElement).value).toBe(String(personIdOf(0)));
    const day = screen.getByRole('group', { name: 'Sun 20 Dec' });
    expect(within(day).getAllByRole('button', { name: /Manage Bea Villanueva/ }).map((b) => b.textContent)).toEqual([
      'DirectorSunday AM · 9AMAccepted',
      'Stage managerSunday AM · 11:30AMPending',
      'AudioSunday PM · 4PMPending',
    ]);
    const free = screen.getAllByText('Not scheduled');
    expect(free.length).toBeGreaterThan(0);
    for (const line of free) expect(within(line.closest('[role="group"]') as HTMLElement).queryByRole('button', { name: /Manage/ })).toBeNull();
  });

  it('lists both duties a member holds at the same time, by position', async () => {
    renderLeader({ initial: { view: 'member', personId: personIdOf(0) }, loaders: fixtureLoaders('overlap') });
    await settle();
    const day = screen.getByRole('group', { name: 'Sun 20 Dec' });
    expect(within(day).getAllByRole('button', { name: /Manage Bea Villanueva/ }).map((b) => b.textContent)).toEqual([
      'DirectorSunday AM · 9AMAccepted',
      'Camera 2Sunday AM · 9AMPending',
      'Stage managerSunday AM · 11:30AMPending',
      'AudioSunday PM · 4PMPending',
    ]);
  });

  it('shows one muted blackout line and no Assign on a blacked-out date', async () => {
    const { onEdit } = renderLeader({ initial: { view: 'member', personId: personIdOf(2) } });
    await settle();
    await settle();
    const day = screen.getByRole('group', { name: 'Sun 20 Dec' });
    expect(within(day).getByText('Blackout · Unavailable all day')).toBeInTheDocument();
    expect(within(day).queryByRole('button')).toBeNull();
    expect(within(day).queryByText('Not scheduled')).toBeNull();
    const next = screen.getByRole('group', { name: 'Sun 27 Dec' });
    fireEvent.click(within(next).getByRole('button', { name: 'Assign Hannah Lim on Sun 27 Dec' }));
    expect((onEdit as jest.Mock).mock.calls[0][0]).toMatchObject({
      kind: 'member-day',
      date: '2026-12-27',
      person: { personId: personIdOf(2), name: 'Hannah Lim' },
    });
  });

  it('lists team members first and scheduled guests after them', async () => {
    renderLeader({ initial: { view: 'member' } });
    await settle();
    await settle();
    const names = [...(screen.getByRole('combobox', { name: 'Member schedule' }) as HTMLSelectElement).options].map((o) => o.text);
    expect(names.slice(0, 7)).toEqual(['Bea Villanueva', 'Jun Dela Cruz', 'Hannah Lim', 'Tess Navarro-Villaseñor', 'Paolo Reyes', 'Ana Lopez', 'Migs Fernandez']);
    expect(names.slice(7)).toEqual(['Carlo Mendoza', 'Liza Ramos']);
  });
});

describe('long position names (#361)', () => {
  it('offers a wrap point after each slash and keeps the name as it reads', () => {
    const { container } = render(<p>{breakAtSlashes('Documentation/Maintenance')}</p>);
    expect(container.querySelector('p')).toHaveTextContent('Documentation/Maintenance');
    expect(container.querySelectorAll('wbr')).toHaveLength(1);
    expect(container.querySelector('p')!.innerHTML).toBe('Documentation<wbr>/Maintenance');
  });
});

describe('Roster tabs in the address (issue 358)', () => {
  const pause = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  beforeEach(() => window.history.replaceState(null, '', '/roster'));

  it('puts each tab switch in the address as one entry, and Back returns to the previous tab', async () => {
    renderLeader();
    await settle();
    const push = jest.spyOn(window.history, 'pushState');
    fireEvent.click(tab('Team grid'));
    await settle();
    expect(new URLSearchParams(window.location.search).get('view')).toBe('team');
    expect(push).toHaveBeenCalledTimes(1);
    fireEvent.click(tab('Member schedule'));
    await settle();
    expect(new URLSearchParams(window.location.search).get('view')).toBe('member');
    push.mockRestore();
    await act(async () => {
      window.history.back();
    });
    await pause();
    expect(tab('Team grid')).toHaveAttribute('aria-pressed', 'true');
    await act(async () => {
      window.history.back();
    });
    await pause();
    expect(tab('My roster')).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.search).toBe('');
  });

  it('opens the tab and team an address names', async () => {
    const team = fixtureScope().teams[0].groupId;
    window.history.replaceState(null, '', '/roster?view=team&team=' + team);
    renderLeader();
    await settle();
    await settle();
    expect(tab('Team grid')).toHaveAttribute('aria-pressed', 'true');
    expect(new URLSearchParams(window.location.search).get('team')).toBe(String(team));
  });

  it('opens on the Team grid from the Open Runsheet link (?view=team, #372) without an extra entry', async () => {
    window.history.replaceState(null, '', '/roster?view=team');
    const push = jest.spyOn(window.history, 'pushState');
    renderLeader({ initial: { view: 'team' } });
    await settle();
    await settle();
    expect(tab('Team grid')).toHaveAttribute('aria-pressed', 'true');
    expect(new URLSearchParams(window.location.search).get('view')).toBe('team');
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });
});
