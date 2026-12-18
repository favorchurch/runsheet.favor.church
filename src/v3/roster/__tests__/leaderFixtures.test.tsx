/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { LeaderTeamOnly, LeaderTeamPast } from '../leader/fixtures';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/ui/campus-menu/campus-menu.css', () => ({}));
jest.mock('../roster.css', () => ({}));
jest.mock('../leader/leader.css', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/roster',
  useSearchParams: () => new URLSearchParams(),
}));

const settle = () => act(async () => undefined);

describe('leader fixtures against the stamped renders', () => {
  it('RL-past opens Past on Sun 13 Dec with its three services, as past.png (defect 191863)', async () => {
    render(<LeaderTeamPast />);
    await settle();
    const groups = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(groups.slice(1, 3)).toEqual(['Sun 13 Dec', 'Sun 20 Dec']);
    expect(screen.getAllByText(/· Past$/)).toHaveLength(3);
    expect(screen.queryByText('Sun 6 Dec')).not.toBeInTheDocument();
  });

  it('RL-team-only shows the Manila campus switch next to the avatar, as team-only.png (defect 191864)', async () => {
    render(<LeaderTeamOnly />);
    await settle();
    expect(screen.getByRole('button', { name: 'Campus: Manila' })).toBeInTheDocument();
  });
});
