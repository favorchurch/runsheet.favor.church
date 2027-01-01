/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import type { LeaderReadResult, LeaderScope } from '@/lib/v3/roster/leader/leaderTypes';
import { AppShell } from '@/v3/shell/AppShell';
import { getViewerTeamGrid } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import { respondToAssignment } from '@/server-actions/v3/roster/rosterActions';
import { FIXTURE_TODAY } from '../fixtureData';
import { LIVE_EDIT_SERVICES } from '../leader/edit/liveServices';
import { fixtureScope, LEADER_USER, PRODUCTION, WELCOME_BNE } from '../leader/fixtureData';
import { RosterPageClient } from '../RosterPageClient';
import { FIXTURE_TEAM_IDS, volunteerScope, viewerAssignments, VOLUNTEER_USER } from '../viewer/fixtureData';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/server-actions/v3/roster/viewer/viewerReadActions', () => ({
  getViewerTeamGrid: jest.fn(() => new Promise(() => undefined)),
}));
jest.mock('@/server-actions/v3/roster/rosterActions', () => ({ respondToAssignment: jest.fn() }));
// The editor's live services import the write server actions (rockFetch, server-only), which Jest cannot load. This test never opens the editor.
jest.mock('@/v3/roster/leader/edit/liveServices', () => ({
  LIVE_EDIT_SERVICES: {
    grid: jest.fn(() => new Promise(() => undefined)),
    people: jest.fn(() => new Promise(() => undefined)),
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
    // Nothing shows between them: the calendar's toggle is not displayed under 900, where the avatar is.
    const toggle = screen.getByRole('button', { name: 'Hide calendar' });
    expect(avatar.previousElementSibling).toBe(toggle);
    expect(toggle).toHaveClass('v3-cal-tog');
    expect(toggle.previousElementSibling).toContainElement(campus);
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
      jest.mocked(LIVE_EDIT_SERVICES.grid).mockClear();
    });

    it('opens a viewer on the Team grid and reads it through the viewer action only', async () => {
      await open({ viewer: true, view: 'team' });
      expect(views().getByRole('button', { name: 'Team grid' })).toHaveAttribute('aria-pressed', 'true');
      expect(getViewerTeamGrid).toHaveBeenCalledWith(expect.objectContaining({ groupId: FIXTURE_TEAM_IDS.production }));
      expect(LIVE_EDIT_SERVICES.grid).not.toHaveBeenCalled();
    });

    it('opens a viewer on My roster without the param and reads no grid', async () => {
      await open({ viewer: true });
      expect(views().getByRole('button', { name: 'My roster' })).toHaveAttribute('aria-pressed', 'true');
      expect(getViewerTeamGrid).not.toHaveBeenCalled();
    });

    it('opens a leader on the Team grid through the leader read only', async () => {
      await open({ view: 'team' });
      expect(views().getByRole('button', { name: 'Team grid' })).toHaveAttribute('aria-pressed', 'true');
      expect(LIVE_EDIT_SERVICES.grid).toHaveBeenCalled();
      expect(getViewerTeamGrid).not.toHaveBeenCalled();
    });
  });

  describe('the Roster badge', () => {
    const waiting = viewerAssignments().filter((a) => a.status === 'needs-response');
    const badge = () => Number(document.querySelector('.v3-count')?.textContent ?? 0);
    const page = (open = true) => (
      <AppShell user={VOLUNTEER_USER} confirmed={{ personId: 7, campuses: [] }} liveRosterCount current="roster">
        {open ? (
          <RosterPageClient version="2026-12-13T01:00:00.000Z" personId={7} today={FIXTURE_TODAY} data={{ state: 'ready', assignments: viewerAssignments() }} />
        ) : null}
      </AppShell>
    );
    let answer: (result: { success: boolean; status: string; declineReasonId: null; error?: string }) => void;
    const mockFetch = jest.fn();
    beforeEach(() => {
      jest.useFakeTimers({ now: new Date(`${FIXTURE_TODAY}T01:00:00.000Z`) });
      jest.mocked(respondToAssignment).mockReturnValue(new Promise((resolve) => (answer = resolve as never)));
      mockFetch.mockReset().mockResolvedValue({ ok: false, status: 502 });
      globalThis.fetch = mockFetch as never;
    });
    afterEach(() => jest.useRealTimers());
    const accept = () => act(async () => screen.getAllByRole('button', { name: /^Accept/ })[0].click());

    it('shows what the page read, drops as soon as a request is accepted, and comes back when that fails', async () => {
      expect(waiting.length).toBeGreaterThan(0);
      await act(async () => void render(page()));
      expect(badge()).toBe(waiting.length);
      await accept();
      expect(respondToAssignment).toHaveBeenCalled();
      expect(badge()).toBe(waiting.length - 1);
      await act(async () => answer({ success: false, status: 'needs-response', declineReasonId: null, error: 'Rock refused.' }));
      expect(badge()).toBe(waiting.length);
    });

    it('stays down once Rock has taken the answer', async () => {
      await act(async () => void render(page()));
      await accept();
      await act(async () => answer({ success: true, status: 'confirmed', declineReasonId: null }));
      expect(badge()).toBe(waiting.length - 1);
    });

    it('asks the server when Rock answers after Roster was left', async () => {
      let view!: ReturnType<typeof render>;
      await act(async () => void (view = render(page())));
      await accept();
      await act(async () => view.rerender(page(false)));
      expect(mockFetch).not.toHaveBeenCalled();
      await act(async () => answer({ success: false, status: 'needs-response', declineReasonId: null }));
      expect(mockFetch).toHaveBeenCalledWith('/api/v3/me/roster-count', expect.anything());
    });
  });
});
