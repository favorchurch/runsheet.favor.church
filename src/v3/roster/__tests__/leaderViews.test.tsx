/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { LeaderReadResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { fixtureGrid, fixtureLoaders, fixtureScope, personIdOf, PRODUCTION } from '../leader/fixtureData';
import type { LeaderInitial, LeaderLoaders, OnLeaderEdit } from '../leader/types';
import { ROSTER_SUB, RosterScreen, type RosterScreenProps } from '../RosterScreen';

function renderLeader({
  initial,
  loaders = fixtureLoaders(),
  onEdit = jest.fn(),
  online = true,
  edit = true,
  scope = { ok: true as const, data: fixtureScope() },
  roster,
}: {
  initial?: LeaderInitial;
  loaders?: LeaderLoaders;
  onEdit?: OnLeaderEdit;
  online?: boolean;
  edit?: boolean;
  scope?: NonNullable<RosterScreenProps['leader']>['scope'];
  roster?: RosterScreenProps['initial'];
} = {}) {
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={fixtureRespond}
      online={online}
      initial={roster}
      leader={{ scope, loaders, onEdit: edit ? onEdit : undefined, homeCampus: 'MNL', initial }}
    />,
  );
  return { onEdit, loaders };
}

const settle = () => act(async () => undefined);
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
    expect(heads).toContain('9:00 AMSunday AM · 3 gaps');
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual([
      'Director',
      'Camera 1',
      'Camera 2',
      'Screens',
      'Lighting',
      'Audio',
      'Stage manager',
    ]);
    // Sun 6 Dec is history: hidden until Past.
    expect(within(table).queryByText('Sun 6 Dec')).not.toBeInTheDocument();
    expect((screen.getByRole('combobox', { name: 'Date' }) as HTMLSelectElement).value).toBe('2026-12-20');
  });

  it('opens the picker hook from a cell with everyone already in it, and adds rather than replaces', async () => {
    const { onEdit } = renderLeader({ initial: { view: 'team' } });
    await settle();
    const cell = screen.getByRole('button', { name: 'Edit Camera 1, Sun 20 Dec, Sunday AM 9:00 AM, Jun Dela Cruz, Pending; Carlo Mendoza, Accepted' });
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
    const past = screen.getByText('Sun 6 Dec').closest('th') as HTMLElement;
    expect(past).toHaveClass('v3-lr-old');
    expect(screen.queryByRole('button', { name: /Sun 6 Dec/ })).not.toBeInTheDocument();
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
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toContain('10:00 AMSunday AM · 2 gaps');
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
    expect(grid).toHaveBeenCalledWith({ groupId: 1, from: '2026-11-15', to: '2027-04-17' });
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
  it('groups a member’s duties by date, with a Not scheduled line for an empty date', async () => {
    renderLeader({ initial: { view: 'member', personId: personIdOf(0) } });
    await settle();
    expect((screen.getByRole('combobox', { name: 'Member schedule' }) as HTMLSelectElement).value).toBe(String(personIdOf(0)));
    const day = screen.getByRole('group', { name: 'Sun 20 Dec' });
    expect(within(day).getAllByRole('button', { name: /Manage Bea Villanueva/ }).map((b) => b.textContent)).toEqual([
      'DirectorSunday AM · 9:00 AMAccepted',
      'Stage managerSunday AM · 11:30 AMPending',
      'AudioSunday PM · 4:00 PMPending',
    ]);
    const free = screen.getAllByText('Not scheduled');
    expect(free.length).toBeGreaterThan(0);
    for (const line of free) expect(within(line.closest('[role="group"]') as HTMLElement).queryByRole('button', { name: /Manage/ })).toBeNull();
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
