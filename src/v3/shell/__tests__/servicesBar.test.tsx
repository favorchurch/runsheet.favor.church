/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { FIXTURE_GROUPS, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '@/v3/services/fixtures/data';
import type { ServiceGroupView } from '@/v3/services/model';
import { servicesSubLine } from '@/v3/services/model';
import { ServicesScreen } from '@/v3/services/ServicesScreen';
import type { ServicesPageData } from '@/v3/services/types';
import { PageSkeleton } from '../PageSkeleton';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/services',
}));

type Row = ServiceGroupView['services'][number];
const row = (id: number, campus: Row['campus']): Row => ({ ...FIXTURE_GROUPS[0].services[0], id, campus });

const GROUPS: ServiceGroupView[] = [
  { key: 'today', label: 'Today', services: [row(1, 'MNL'), row(2, 'MNL'), row(3, 'BNE')] },
  { key: 'later', label: 'Later', services: [row(4, 'MNL'), row(5, 'BNE'), row(6, 'MNL')] },
  { key: 'archived', label: 'Archived', services: [row(7, 'MNL'), row(8, 'MNL'), row(9, 'BNE')] },
];

function renderScreen(data: Partial<ServicesPageData> = {}, props: { online?: boolean } = {}) {
  return render(
    <ServicesScreen
      data={{ ...fixtureData(), groups: GROUPS, ...data }}
      serviceActions={fixtureServiceActions()}
      templateActions={fixtureTemplateActions}
      now={new Date('2026-12-13T09:47:00+08:00')}
      {...props}
    />,
  );
}

const sub = () => document.querySelector('.v3-top-sub')?.textContent;

describe('Services second line (SPEC 14.21 T3)', () => {
  it('names the campus when there is one', () => {
    renderScreen({ campuses: ['MNL'] });
    expect(sub()).toBe('Manila campus');
  });

  it('counts the services of the chosen campus that are not archived when there are several', () => {
    renderScreen();
    expect(sub()).toBe('4 services you can open');
  });

  it('follows the campus the person switches to, and never counts archived services', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    expect(sub()).toBe('2 services you can open');
    expect(screen.getByRole('button', { name: 'Campus: Brisbane' })).toBeInTheDocument();
  });

  it('does not count what the search or the type filter hides', () => {
    renderScreen();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing matches this' } });
    expect(sub()).toBe('4 services you can open');
  });

  it('counts a service that names no campus under every campus, as the list shows it', () => {
    renderScreen({ groups: [{ key: 'today', label: 'Today', services: [row(1, undefined as unknown as Row['campus']), row(2, 'BNE')] }] });
    expect(sub()).toBe('1 service you can open');
  });

  it('keeps the campus line when the list is empty or could not be loaded', () => {
    const { unmount } = renderScreen({ groups: [] });
    expect(sub()).toBe('Manila campus');
    unmount();
    renderScreen({ error: 'Rock did not answer.' });
    expect(sub()).toBe('Manila campus');
  });

  it('builds the line from its parts', () => {
    const base = { campus: 'MNL' as const, multiCampus: true, openable: 8 };
    expect(servicesSubLine(base)).toBe('8 services you can open');
    expect(servicesSubLine({ ...base, openable: 1 })).toBe('1 service you can open');
    expect(servicesSubLine({ ...base, openable: 0 })).toBe('Manila campus');
    expect(servicesSubLine({ ...base, error: true })).toBe('Manila campus');
    expect(servicesSubLine({ ...base, multiCampus: false })).toBe('Manila campus');
    expect(servicesSubLine({ ...base, campus: 'BNE', multiCampus: false })).toBe('Brisbane campus');
    expect(servicesSubLine({ ...base, campus: null })).toBeUndefined();
  });
});

describe('Services offline strip (SPEC 14.3 C16)', () => {
  it('shows the strip as a sibling of the page bar, written before it for the shell to seat under it', () => {
    const { container } = renderScreen({}, { online: false });
    const strip = screen.getByRole('status');
    expect(strip).toHaveClass('v3-offline-strip');
    expect(strip).toHaveTextContent(/^Offline\. Showing what was last confirmed\.$/);
    expect(strip.parentElement).toBe(container);
    expect(strip.nextElementSibling).toBe(document.querySelector('.v3-top'));
  });

  it('shows no strip while online, and the bar is the same either way', () => {
    const online = renderScreen({}, { online: true });
    expect(screen.queryByRole('status')).toBeNull();
    const heading = within(document.querySelector('.v3-top') as HTMLElement).getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Services');
    online.unmount();
    renderScreen({}, { online: false });
    expect(within(document.querySelector('.v3-top') as HTMLElement).getByRole('heading', { level: 1 })).toHaveTextContent('Services');
  });

  it('keeps the strip and the campus line when the list failed to load', () => {
    renderScreen({ error: 'Rock did not answer.' }, { online: false });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(sub()).toBe('Manila campus');
  });
});

describe('loading placeholders (SPEC 14.3 C13)', () => {
  const shellUser = { name: 'Bea', initials: 'B', campus: 'Manila', email: 'b@example.test' };

  it('keeps the page bar with its title while the body is a placeholder', () => {
    render(<PageSkeleton title="Roster" sub="Your Rock roster assignments" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Roster' })).toBeInTheDocument();
    expect(document.querySelector('.v3-top-sub')).toHaveTextContent('Your Rock roster assignments');
    expect(screen.getByRole('status')).toHaveTextContent('Loading roster');
    expect(document.querySelector('.v3-page')).toHaveAttribute('aria-busy', 'true');
    expect(document.querySelectorAll('.v3-pg-sk > li').length).toBeGreaterThan(0);
  });

  it('keeps the campus line on Services from the signed-in campus', () => {
    const { ShellContext } = jest.requireActual('../ShellContext');
    render(
      <ShellContext.Provider value={{ user: shellUser, openAccount: () => undefined }}>
        <PageSkeleton title="Services" campusLine />
      </ShellContext.Provider>,
    );
    expect(sub()).toBe('Manila campus');
  });

  it('has no second line when the campus is not known', () => {
    render(<PageSkeleton title="Services" campusLine />);
    expect(document.querySelector('.v3-top-sub')).toBeNull();
  });
});
