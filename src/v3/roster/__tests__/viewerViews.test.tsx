/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { LeaderReadResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { ViewerScope } from '@/lib/v3/roster/viewer/viewerTypes';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { fixtureScope } from '../leader/fixtureData';
import { ROSTER_SUB, RosterScreen, type RosterScreenProps } from '../RosterScreen';
import type { ViewerInitial, ViewerLoaders } from '../viewer/types';
import {
  fixtureGrid,
  fixtureLoaders,
  fixturePhotoSrc,
  staffScope,
  viewerAssignments,
  VIEWER_TODAY,
  volunteerScope,
} from '../viewer/fixtureData';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/ui/campus-menu/campus-menu.css', () => ({}));
jest.mock('../roster.css', () => ({}));
jest.mock('../leader/leader.css', () => ({}));
jest.mock('../viewer/viewer.css', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/roster',
  useSearchParams: () => new URLSearchParams(),
}));

const settle = () => act(async () => undefined);
const tab = (name: string) => within(screen.getByRole('group', { name: 'Roster views' })).getByRole('button', { name });

function renderViewer({
  scope = volunteerScope(),
  loaders = fixtureLoaders(),
  initial = { view: 'team' },
  online = true,
  data = { state: 'ready', assignments: viewerAssignments() },
  leader,
  appPhotos = false,
}: {
  scope?: ViewerScope;
  loaders?: ViewerLoaders;
  initial?: ViewerInitial;
  online?: boolean;
  data?: RosterScreenProps['data'];
  leader?: RosterScreenProps['leader'];
  /** Load pictures from the app's photo route, not the fixture's drawn faces. */
  appPhotos?: boolean;
} = {}) {
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={data}
      respond={fixtureRespond}
      online={online}
      loadedAt="9:46 AM"
      leader={leader}
      viewer={{ scope: { ok: true, data: scope }, loaders, homeCampus: 'MNL', today: VIEWER_TODAY, photoSrc: appPhotos ? undefined : fixturePhotoSrc, initial }}
    />,
  );
  return { loaders };
}

describe('Team grid for viewers', () => {
  it('shows the tabs, a View only label on Team grid only, and no Edit anywhere', async () => {
    renderViewer();
    await settle();
    expect(tab('My roster')).toHaveAttribute('aria-pressed', 'false');
    expect(tab('Team grid')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Member schedule' })).not.toBeInTheDocument();
    const label = screen.getByText('View only');
    expect(label.closest('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Edit|Done)$/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Assign/)).not.toBeInTheDocument();
    fireEvent.click(tab('My roster'));
    expect(screen.queryByText('View only')).not.toBeInTheDocument();
  });

  it('has no button, link or other control inside a grid cell', async () => {
    renderViewer();
    await settle();
    const grid = screen.getByRole('region', { name: 'Team by date and service time' });
    const cells = within(grid).getAllByRole('cell');
    expect(cells.length).toBeGreaterThan(10);
    for (const cell of cells) {
      expect(within(cell).queryByRole('button')).toBeNull();
      expect(cell.querySelector('button, a, input, select, textarea, [tabindex]')).toBeNull();
    }
  });

  it('draws the matrix: N open notes, Open cells, You with the full name kept, muted Declined', async () => {
    renderViewer();
    await settle();
    expect(screen.getAllByRole('columnheader', { name: /9AM\s*Sunday AM · 1 open/ })[0]).toBeInTheDocument();
    expect(screen.getAllByText('Open').length).toBeGreaterThan(0);
    // Bea's own entry: "You", with her name for assistive tech.
    const you = screen.getAllByText('You')[0];
    expect(you.closest('.pv-name')).toHaveTextContent('You (Bea Villanueva)');
    expect(screen.queryByText('Bea Villanueva')).not.toBeInTheDocument();
    const declined = document.querySelector('.pv-declined') as HTMLElement;
    expect(declined).toHaveTextContent('Declined');
    expect(declined.querySelector('.v3-tag-quiet')).not.toBeNull();
    // An open position lists its declined person under Open.
    const open = Array.from(document.querySelectorAll('.v3-lr-gap')).find((c) => c.querySelector('.pv-declined')) as HTMLElement;
    expect(open.firstElementChild).toHaveTextContent('Open');
  });

  it('uses initials without a photo and the photo route source with one', async () => {
    renderViewer();
    await settle();
    expect(document.querySelectorAll('.pv-av img').length).toBeGreaterThan(0);
    expect(document.querySelector('.pv-av img')).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml'));
    expect(screen.getAllByText('TN').length).toBeGreaterThan(0);
  });

  it('asks the photo route about the window on screen', async () => {
    renderViewer({ appPhotos: true });
    await settle();
    const src = () => document.querySelector('.pv-av img')!.getAttribute('src');
    expect(src()).toMatch(/^\/api\/v3\/roster\/photo\?groupId=11&personId=\d+&from=2026-12-20$/);
    fireEvent.click(screen.getByRole('button', { name: 'Next 6 weeks' }));
    await settle();
    expect(src()).toMatch(/&from=2027-01-31$/);
  });

  it('falls back to initials when a photo does not load', async () => {
    renderViewer();
    await settle();
    const img = document.querySelector('.pv-av img') as HTMLImageElement;
    const avatar = img.parentElement as HTMLElement;
    fireEvent.error(img);
    expect(avatar.querySelector('img')).toBeNull();
    expect(avatar.textContent).toMatch(/^[A-Z?]{1,2}$/);
  });

  it('pages six weeks at a time, with Today only when away from the current window', async () => {
    const { loaders } = renderViewer();
    await settle();
    const grid = jest.spyOn(loaders, 'grid');
    expect(screen.getByText('20 Dec – 24 Jan')).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next 6 weeks' }));
    await settle();
    expect(screen.getByText('31 Jan – 7 Mar')).toBeInTheDocument();
    expect(grid).toHaveBeenLastCalledWith({ groupId: 11, from: '2027-01-31', to: '2027-03-13' });
    fireEvent.click(screen.getByRole('button', { name: 'Previous 6 weeks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous 6 weeks' }));
    await settle();
    expect(screen.getByText('8 Nov – 13 Dec')).toBeInTheDocument();
    // The window before today is Past and muted.
    expect(screen.getAllByText(/· Past$/).length).toBeGreaterThan(0);
    expect(document.querySelector('.v3-lr-group.v3-lr-old')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await settle();
    expect(screen.getByText('20 Dec – 24 Jan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('says No services in these 6 weeks for an empty window and keeps the pager', async () => {
    renderViewer({ loaders: fixtureLoaders('empty'), initial: { view: 'team', offset: 1 } });
    await settle();
    expect(screen.getByText('No services in these 6 weeks')).toBeInTheDocument();
    expect(screen.getByText('Production has nothing scheduled in Rock from 31 Jan to 7 Mar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next 6 weeks' })).toBeEnabled();
  });

  it('shows the skeleton while reading', async () => {
    renderViewer({ loaders: fixtureLoaders('loading') });
    await settle();
    expect(screen.getByRole('status', { name: 'Loading roster' })).toBeInTheDocument();
  });

  it('recovers from a failed read with Try again', async () => {
    renderViewer({ loaders: fixtureLoaders('error') });
    await settle();
    expect(screen.getByText('Couldn’t load this roster')).toBeInTheDocument();
    expect(screen.getByText('Check your connection, then try again.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.getByRole('region', { name: 'Team by date and service time' })).toBeInTheDocument();
  });

  it('disables the Team select and the pager offline, with the reason, and says what was loaded', async () => {
    renderViewer({ scope: volunteerScope(['production', 'worship']), online: false });
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('Offline. Showing what was last loaded at 9:46 AM.');
    expect(screen.getByRole('combobox', { name: 'Team' })).toBeDisabled();
    for (const name of ['Previous 6 weeks', 'Next 6 weeks']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('title', 'Reconnect to see other weeks');
    }
    // What was loaded stays readable.
    expect(screen.getByRole('region', { name: 'Team by date and service time' })).toBeInTheDocument();
  });

  it('shows one team as bold text and several as a Team select', async () => {
    renderViewer();
    await settle();
    expect(screen.queryByRole('combobox', { name: 'Team' })).not.toBeInTheDocument();
    expect(document.querySelector('.pv-team-static')).toHaveTextContent('Production');
  });

  it('gives a volunteer on two teams the Team select, landing on the next assignment team', async () => {
    const worship = [{ ...viewerAssignments()[1], team: 'Worship' }];
    renderViewer({ scope: volunteerScope(['production', 'worship']), data: { state: 'ready', assignments: worship }, initial: { view: 'team' } });
    await settle();
    const select = screen.getByRole('combobox', { name: 'Team' });
    expect(select).toHaveValue('12');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Production', 'Worship']);
    expect(select.querySelector('optgroup')).toBeNull();
    fireEvent.change(select, { target: { value: '11' } });
    await settle();
    expect(document.querySelector('.v3-lr-table')).not.toBeNull();
  });

  it('lists staff the teams at their campus in one optgroup, with no calendar when they have no assignments', async () => {
    renderViewer({ scope: staffScope(), data: { state: 'ready', assignments: [] }, initial: { view: 'team' } });
    await settle();
    const select = screen.getByRole('combobox', { name: 'Team' });
    const groups = select.querySelectorAll('optgroup');
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveAttribute('label', 'Manila teams');
    // No team of their own: the first team at their campus alphabetically.
    expect(select).toHaveValue('14');
    expect(Array.from(groups[0].querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Kids', 'Parking', 'Prayer', 'Production', 'Welcome', 'Worship']);
    expect(screen.queryByRole('complementary', { name: 'My roster' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Campus:/ })).not.toBeInTheDocument();
  });

  it('puts the calendar beside the grid for a viewer who has assignments', async () => {
    renderViewer();
    await settle();
    expect(screen.getByRole('complementary', { name: 'My roster' })).toBeInTheDocument();
  });

  it('gives only a volunteer whose teams span two campuses the campus menu', async () => {
    const scope = volunteerScope(['production']);
    const bne = { ...scope.teams[0], groupId: 99, name: 'Welcome', campus: 'BNE' as const, timeZone: 'Australia/Brisbane' };
    renderViewer({ scope: { ...scope, teams: [...scope.teams, bne], campuses: ['MNL', 'BNE'] } });
    await settle();
    expect(screen.getByRole('button', { name: 'Campus: Manila' })).toBeInTheDocument();
  });

  it('reads nothing but the team grid', async () => {
    const { loaders } = renderViewer();
    const grid = jest.spyOn(loaders, 'grid');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Next 6 weeks' }));
    await settle();
    expect(Object.keys(loaders)).toEqual(['grid']);
    expect(grid).toHaveBeenCalledWith(expect.objectContaining({ groupId: 11 }));
  });
});

describe('My roster for viewers', () => {
  it('keeps the tabs, drops the sub line and keeps accept and decline', async () => {
    renderViewer({ initial: { view: 'mine' }, data: { state: 'ready', assignments: volunteerAssignments() } });
    await settle();
    expect(tab('My roster')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(ROSTER_SUB)).not.toBeInTheDocument();
    expect(screen.queryByText('View only')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Accept' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Decline' }).length).toBeGreaterThan(0);
  });

  it('shows no tabs and the sub line to someone who reads no team', async () => {
    renderViewer({ scope: { ...volunteerScope(), kind: 'none', teams: [], campuses: [] } });
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
    expect(screen.getByText(ROSTER_SUB)).toBeInTheDocument();
  });

  it('leaves a leader on the leader views', async () => {
    renderViewer({ leader: { scope: { ok: true, data: fixtureScope() }, loaders: { grid: jest.fn() } as never, homeCampus: 'MNL' } });
    await settle();
    expect(screen.getByRole('button', { name: 'Member schedule' })).toBeInTheDocument();
    expect(screen.queryByText('View only')).not.toBeInTheDocument();
  });
});

describe('/roster?view=team landing', () => {
  it('opens the Team grid on the current window and the team of the next assignment', async () => {
    renderViewer({ scope: volunteerScope(['production', 'worship']), initial: { view: 'team' }, data: { state: 'ready', assignments: [{ ...viewerAssignments()[1], team: 'Worship' }] } });
    await settle();
    expect(tab('Team grid')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('20 Dec – 24 Jan')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Team' })).toHaveValue('12');
  });

  it('falls back to the first team alphabetically when there is no assignment to follow', async () => {
    renderViewer({ scope: volunteerScope(['worship', 'production']), initial: { view: 'team' }, data: { state: 'ready', assignments: [] } });
    await settle();
    expect(screen.getByRole('combobox', { name: 'Team' })).toHaveValue('11');
  });

  it('waits for who the person is, so My roster does not flash first', async () => {
    let land: (r: LeaderReadResult<ViewerScope>) => void = () => undefined;
    const scope = new Promise<LeaderReadResult<ViewerScope>>((resolve) => (land = resolve));
    render(
      <RosterScreen
        today={FIXTURE_TODAY}
        data={{ state: 'ready', assignments: viewerAssignments() }}
        respond={fixtureRespond}
        viewer={{ scope, loaders: fixtureLoaders(), today: VIEWER_TODAY, photoSrc: fixturePhotoSrc, initial: { view: 'team' } }}
      />,
    );
    await settle();
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading your roster' })).toBeInTheDocument();
    await act(async () => land({ ok: true, data: volunteerScope() }));
    expect(tab('Team grid')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'Team by date and service time' })).toBeInTheDocument();
  });

  it('falls back to My roster when the person reads no team', async () => {
    render(
      <RosterScreen
        today={FIXTURE_TODAY}
        data={{ state: 'ready', assignments: volunteerAssignments() }}
        respond={fixtureRespond}
        viewer={{ scope: Promise.resolve(null), loaders: fixtureLoaders(), initial: { view: 'team' } }}
      />,
    );
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
    expect(screen.getByText(ROSTER_SUB)).toBeInTheDocument();
  });
});

describe('fixtures', () => {
  it('draw the stamped windows: the current one, the six weeks after and the six before', () => {
    const now: TeamGrid = fixtureGrid('production', VIEWER_TODAY);
    expect(now.occurrences[0].date).toBe(VIEWER_TODAY);
    expect(now.occurrences.some((o) => o.service === 'Christmas Eve')).toBe(true);
    expect(fixtureGrid('production', '2026-12-20', { empty: true }).occurrences).toEqual([]);
    expect(fixtureGrid('production', '2026-11-08').occurrences.every((o) => o.date < VIEWER_TODAY)).toBe(true);
  });
});
