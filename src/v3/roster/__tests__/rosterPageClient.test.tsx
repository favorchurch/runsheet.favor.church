/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import type { LeaderReadResult, LeaderScope } from '@/lib/v3/roster/leader/leaderTypes';
import { AppShell } from '@/v3/shell/AppShell';
import { getLeaderTeamGrid } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { getViewerTeamGrid } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import { FIXTURE_TODAY } from '../fixtureData';
import { fixtureScope, LEADER_USER, PRODUCTION, WELCOME_BNE } from '../leader/fixtureData';
import { RosterPageClient } from '../RosterPageClient';
import { FIXTURE_TEAM_IDS, volunteerScope, viewerAssignments, VOLUNTEER_USER } from '../viewer/fixtureData';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/server-actions/v3/roster/leader/read/leaderReadActions', () => ({
  getLeaderTeamGrid: jest.fn(() => new Promise(() => undefined)),
  searchLeaderPicker: jest.fn(() => new Promise(() => undefined)),
}));
jest.mock('@/server-actions/v3/roster/viewer/viewerReadActions', () => ({
  getViewerTeamGrid: jest.fn(() => new Promise(() => undefined)),
}));
jest.mock('@/server-actions/v3/roster/rosterActions', () => ({ respondToAssignment: jest.fn() }));
// The editor's live services import the write server actions (rockFetch, server-only), which Jest cannot load. This test never opens the editor.
jest.mock('@/v3/roster/leader/edit/liveServices', () => ({
  LIVE_EDIT_SERVICES: {
    grid: jest.fn(),
    people: jest.fn(),
    assign: jest.fn(),
    remove: jest.fn(),
    move: jest.fn(),
    resend: jest.fn(),
    markAccepted: jest.fn(),
  },
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/roster',
  useSearchParams: () => new URLSearchParams(),
}));

describe('/roster page client (the real page, not a fixture)', () => {
  it.each([
    ['a one-campus leader (Manila only)', [PRODUCTION], ['Manila']],
    ['a multi-campus leader (Manila and Brisbane)', [PRODUCTION, WELCOME_BNE], ['Manila', 'Brisbane']],
  ])('puts the Manila campus switch directly left of the avatar once the scope of %s streams in (A10, defect 191864)', async (_who, teams, listed) => {
    let land: (r: LeaderReadResult<LeaderScope>) => void = () => undefined;
    const scope = new Promise<LeaderReadResult<LeaderScope>>((resolve) => (land = resolve));
    // As on the page: the roster read and the scope are both still in flight at the first frame.
    const { container } = await act(async () =>
      render(
        <AppShell user={LEADER_USER} rosterCount={1} current="roster">
          <RosterPageClient version="v1" today={FIXTURE_TODAY} data={new Promise(() => undefined)} leader={{ scope, homeCampus: 'MNL' }} />
        </AppShell>,
      ),
    );
    expect(screen.queryByRole('button', { name: /Campus:/ })).not.toBeInTheDocument();
    await act(async () => land({ ok: true, data: fixtureScope(teams) }));
    const campus = screen.getByRole('button', { name: 'Campus: Manila' });
    const bar = container.querySelector('header.v3-top .v3-top-r') as HTMLElement;
    const avatar = bar.querySelector('.v3-top-av') as HTMLElement;
    expect(avatar).toHaveAccessibleName('Account: Mara Santos');
    // Nothing sits between them: the campus control is the avatar's previous sibling.
    expect(avatar.previousElementSibling).toContainElement(campus);
    await act(async () => campus.click());
    expect(screen.getAllByRole('menuitemradio').map((i) => i.textContent)).toEqual(listed);
  });

  describe('/roster?view=team', () => {
    const views = () => within(screen.getByRole('group', { name: 'Roster views' }));
    const open = async (props: { view?: 'team'; viewer?: boolean }) => {
      await act(async () =>
        render(
          <AppShell user={props.viewer ? VOLUNTEER_USER : LEADER_USER} rosterCount={1} current="roster">
            <RosterPageClient
              version="v1"
              today={FIXTURE_TODAY}
              data={{ state: 'ready', assignments: viewerAssignments() }}
              view={props.view}
              {...(props.viewer
                ? { viewer: { scope: { ok: true as const, data: volunteerScope() }, homeCampus: 'MNL' as const } }
                : { leader: { scope: Promise.resolve({ ok: true as const, data: fixtureScope([PRODUCTION]) }), homeCampus: 'MNL' as const } })}
            />
          </AppShell>,
        ),
      );
    };
    beforeEach(() => {
      jest.mocked(getViewerTeamGrid).mockClear();
      jest.mocked(getLeaderTeamGrid).mockClear();
    });

    it('opens a viewer on the Team grid and reads it through the viewer action only', async () => {
      await open({ viewer: true, view: 'team' });
      expect(views().getByRole('button', { name: 'Team grid' })).toHaveAttribute('aria-pressed', 'true');
      expect(getViewerTeamGrid).toHaveBeenCalledWith(expect.objectContaining({ groupId: FIXTURE_TEAM_IDS.production }));
      expect(getLeaderTeamGrid).not.toHaveBeenCalled();
    });

    it('opens a viewer on My roster without the param and reads no grid', async () => {
      await open({ viewer: true });
      expect(views().getByRole('button', { name: 'My roster' })).toHaveAttribute('aria-pressed', 'true');
      expect(getViewerTeamGrid).not.toHaveBeenCalled();
    });

    it('opens a leader on the Team grid through the leader action only', async () => {
      await open({ view: 'team' });
      expect(views().getByRole('button', { name: 'Team grid' })).toHaveAttribute('aria-pressed', 'true');
      expect(getLeaderTeamGrid).toHaveBeenCalled();
      expect(getViewerTeamGrid).not.toHaveBeenCalled();
    });
  });
});
