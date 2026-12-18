/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import type { LeaderReadResult, LeaderScope } from '@/lib/v3/roster/leader/leaderTypes';
import { AppShell } from '@/v3/shell/AppShell';
import { FIXTURE_TODAY } from '../fixtureData';
import { fixtureScope, LEADER_USER, PRODUCTION } from '../leader/fixtureData';
import { RosterPageClient } from '../RosterPageClient';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/server-actions/v3/roster/leader/read/leaderReadActions', () => ({
  getLeaderTeamGrid: jest.fn(() => new Promise(() => undefined)),
  searchLeaderPicker: jest.fn(() => new Promise(() => undefined)),
}));
jest.mock('@/server-actions/v3/roster/rosterActions', () => ({ respondToAssignment: jest.fn() }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/roster',
  useSearchParams: () => new URLSearchParams(),
}));

describe('/roster page client (the real page, not a fixture)', () => {
  it('puts the Manila campus switch directly left of the avatar once a one-campus leader scope streams in (A10, defect 191864)', async () => {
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
    await act(async () => land({ ok: true, data: fixtureScope([PRODUCTION]) }));
    const campus = screen.getByRole('button', { name: 'Campus: Manila' });
    const bar = container.querySelector('header.v3-top .v3-top-r') as HTMLElement;
    const avatar = bar.querySelector('.v3-top-av') as HTMLElement;
    expect(avatar).toHaveAccessibleName('Account: Mara Santos');
    // Nothing sits between them: the campus control is the avatar's previous sibling.
    expect(avatar.previousElementSibling).toContainElement(campus);
  });
});
