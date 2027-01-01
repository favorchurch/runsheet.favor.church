/**
 * @jest-environment jsdom
 */
// Rico, 31 Dec 2026: the calendar can be hidden, ingress and egress show no time, and declined people are muted.
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { assignment, FIXTURE_TODAY, fixtureRespond } from '../fixtureData';
import { fixtureLoaders, fixtureScope, LEADER_TODAY, personIdOf } from '../leader/fixtureData';
import { conflictText, destinationLabel, destinationsFor, serviceTime } from '../leader/edit/editModel';
import type { LeaderInitial } from '../leader/types';
import { calendarCookieName } from '../calendarPreference';
import { serviceName, serviceTitle } from '../model';
import { RosterScreen, type RosterScreenProps } from '../RosterScreen';

const DAY = '2027-01-03';
const mine = [
  assignment({ attendanceId: 1, date: DAY, service: 'MNL Ingress', startTime: '00:00', role: 'Camera 1', team: 'Production', status: 'needs-response' }),
  assignment({ attendanceId: 2, date: DAY, service: 'MNL Metrotent 4PM', startTime: '16:00', role: 'Camera 1', team: 'Production', status: 'declined' }),
];

async function open(initial?: LeaderInitial, props: Partial<RosterScreenProps> = {}) {
  // The address carries the view (issue 358), so every render starts on a plain /roster.
  window.history.replaceState(null, '', '/roster');
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={{ state: 'ready', assignments: mine }}
      respond={fixtureRespond}
      online
      leader={{ scope: { ok: true, data: fixtureScope() }, loaders: fixtureLoaders('set-up'), onEdit: jest.fn(), homeCampus: 'MNL', today: LEADER_TODAY, initial }}
      {...props}
    />,
  );
  await act(async () => undefined);
}

afterEach(() => {
  for (const id of [7, 8, 9]) document.cookie = `${calendarCookieName(id)}=; path=/; max-age=0`;
});

describe('the calendar toggle', () => {
  const counted = (personId: number) => ({ counted: { personId, readAt: '2026-12-31T08:00:00Z' } });
  const layout = () => document.querySelector('.v3-lr-layout, .v3-roster');

  it('hides the calendar and brings it back from one button, and the grid keeps its place, date and edit mode', async () => {
    await open({ view: 'team', edit: true }, counted(7));
    const table = screen.getByRole('table');
    const toggle = screen.getByRole('button', { name: 'Hide calendar' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(layout()).not.toHaveAttribute('data-calendar');
    fireEvent.click(toggle);
    expect(layout()).toHaveAttribute('data-calendar', 'hidden');
    expect(screen.getByRole('button', { name: 'Show calendar' })).toBe(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('table')).toBe(table);
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(layout()).not.toHaveAttribute('data-calendar');
    expect(screen.getByRole('table')).toBe(table);
  });

  it('holds across the tabs, and after leaving and coming back to a page the server drew before', async () => {
    await open({ view: 'team' }, counted(8));
    fireEvent.click(screen.getByRole('button', { name: 'Hide calendar' }));
    expect(document.cookie).toContain(`${calendarCookieName(8)}=hidden`);
    fireEvent.click(screen.getByRole('button', { name: 'My roster' }));
    expect(layout()).toHaveClass('v3-roster');
    expect(layout()).toHaveAttribute('data-calendar', 'hidden');
    cleanup();
    await open({ view: 'team' }, { ...counted(8), calendarHidden: false });
    expect(layout()).toHaveAttribute('data-calendar', 'hidden');
    cleanup();
    // Someone else on the same device has their own choice.
    await open({ view: 'team' }, counted(9));
    expect(layout()).not.toHaveAttribute('data-calendar');
  });

  it('starts as the server read it, and shows no toggle when there is no calendar', async () => {
    await open({ view: 'team' }, { calendarHidden: true });
    expect(layout()).toHaveAttribute('data-calendar', 'hidden');
    cleanup();
    await open({ view: 'team' }, { data: { state: 'error' } });
    expect(screen.queryByRole('button', { name: /calendar/ })).not.toBeInTheDocument();
  });

  it('is only drawn where there is a right column', () => {
    const css = readFileSync(path.join(process.cwd(), 'src/v3/roster/roster.css'), 'utf8');
    expect(css).toMatch(/\.v3 \.v3-cal-tog \{\s*display: none;\s*\}\s*@media \(min-width: 900px\)/);
    // Hidden takes the calendar and its column away on every tab: beside the team views, and on My roster.
    const leader = readFileSync(path.join(process.cwd(), 'src/v3/roster/leader/leader.css'), 'utf8');
    expect(leader).toMatch(/\.v3-lr-layout\[data-calendar='hidden'\] \{\s*grid-template-columns: minmax\(0, 1fr\);/);
    expect(leader).toMatch(/\.v3-lr-layout\[data-calendar='hidden'\] > \.v3-lr-cal \{\s*display: none;/);
    expect(css).toMatch(/\.v3-roster\[data-calendar='hidden'\] \.v3-roster-cal \{\s*display: none;/);
    expect(css).toMatch(/@media \(max-width: 1179px\) \{\s*\.v3 \.v3-cal-tog\[data-team\] \{\s*display: none;/);
  });
});

describe('ingress and egress', () => {
  it('head their Team grid columns with the word and only the gaps, in time order, with no time anywhere', async () => {
    await open({ view: 'team' });
    const heads = Array.from(document.querySelectorAll('.v3-lr-time')).map((th) => [th.firstChild?.textContent, th.querySelector('span')?.textContent]);
    expect(heads).toEqual([
      ['Ingress', '1 gap'],
      ['10AM', 'MNL Metrotent 10AM 01/03 · All filled'],
      ['4PM', 'MNL Metrotent 4PM 01/03 · 2 gaps'],
      ['Egress', '2 gaps'],
    ]);
    const names = within(screen.getByRole('table')).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names[0]).toBe('Edit Director, Sun 3 Jan, Ingress, Bea Villanueva, Accepted');
    expect(names.join('\n')).not.toMatch(/12AM|8PM|MNL (In|E)gress/);
  });

  it('are the word alone on My roster and in Member schedule', async () => {
    await open({ view: 'mine' });
    expect(screen.getByText('Ingress')).toBeInTheDocument();
    expect(screen.queryByText(/12AM/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Ingress'));
    expect(within(screen.getByRole('dialog')).queryByText(/12AM/)).not.toBeInTheDocument();
    cleanup();
    await open({ view: 'member', personId: personIdOf(4) });
    expect(screen.getByText('Egress')).toBeInTheDocument();
    expect(screen.queryByText(/8PM|MNL Egress/)).not.toBeInTheDocument();
  });

  it('read the same in the editor, its messages and conflicts', () => {
    const at = { service: 'MNL Ingress', startTime: '00:00' };
    expect([serviceName(at), serviceTitle(at), serviceTime(at)]).toEqual(['Ingress', 'Ingress', 'Ingress']);
    expect(serviceTime({ ...at, setUp: 'Ingress Crowne' })).toBe('Ingress Crowne');
    const conflict = { attendanceId: 1, sameService: false, sameTeam: true, team: 'Audio', role: 'FOH', campus: 'MNL', date: DAY, endTime: null, status: 'confirmed', ...at } as const;
    expect(conflictText(conflict)).toBe('FOH at Ingress');
    expect(conflictText({ ...conflict, role: '' })).toBe('Ingress');
  });
});

describe('declined people', () => {
  const cellOf = (name: RegExp) => screen.getByRole('button', { name });

  it('come after everyone who serves, muted, with the word Declined', async () => {
    await open({ view: 'team' });
    const cell = cellOf(/^Edit Director, Sun 3 Jan, MNL Metrotent 10AM/);
    const entries = Array.from(cell.querySelectorAll('.v3-lr-entry'));
    expect(entries.map((e) => [e.textContent, e.classList.contains('v3-declined')])).toEqual([
      ['Bea VillanuevaAccepted', false],
      ['Jun Dela CruzDeclined', true],
    ]);
    expect(entries[1].querySelector('.v3-tag')).toHaveClass('v3-tag-quiet');
    expect(cell).not.toHaveClass('v3-lr-gap');
    expect(cell.querySelector('.v3-lr-open')).toBeNull();
  });

  it('leave the place open when nobody else is in it', async () => {
    await open({ view: 'team' });
    const cell = cellOf(/^Edit Camera 1, Sun 3 Jan, MNL Metrotent 4PM .* Open; Ana Lopez, Declined$/);
    expect(cell).toHaveClass('v3-lr-gap');
    expect(cell.firstElementChild).toHaveTextContent(/^Open$/);
    cleanup();
    await open({ view: 'team', edit: true });
    expect(cellOf(/^Edit Camera 1, Sun 3 Jan, MNL Metrotent 4PM/).firstElementChild).toHaveTextContent('+ Assign');
  });

  it('do not fill a place in the Move list', async () => {
    const read = await fixtureLoaders('set-up').grid({ groupId: 1, from: DAY, to: DAY });
    if (!read.ok) throw new Error('fixture');
    const labels = destinationsFor(read.data, DAY, null).map(destinationLabel);
    expect(labels).toContain('Camera 1 · 4PM · Open');
    expect(labels).toContain('Director · 10AM · 1 assigned');
    expect(labels).toContain('Camera 2 · Egress · Open');
  });

  it('are muted in Member schedule and on My roster', async () => {
    await open({ view: 'member', personId: personIdOf(2) });
    expect(screen.getAllByText('Declined').map((t) => t.closest('.v3-lr-line')?.classList.contains('v3-declined'))).toEqual([true, true]);
    cleanup();
    await open({ view: 'mine' });
    expect(screen.getByText(/MNL Metrotent · 4PM/).closest('.v3-asg-row')).toHaveClass('v3-declined');
    expect(screen.getByText('Ingress').closest('.v3-asg-row')).not.toHaveClass('v3-declined');
  });
});
