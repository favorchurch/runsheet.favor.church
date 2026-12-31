/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { buildServiceRow, groupServices } from '@/lib/v3/services/serviceList';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { fixtureData, fixtureServiceActions, fixtureTemplateActions } from '../../fixtures/data';
import type { ServiceRowView } from '../../model';
import { ServicesScreen } from '../../ServicesScreen';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/services',
}));

const NOW = new Date('2026-12-13T09:47:00+08:00');

function row(id: number, title: string, campus: RunsheetCampusCode, over: Partial<ServiceRowView> = {}): ServiceRowView {
  return { ...buildServiceRow({ id, title, canEdit: false, session: null, growSchedules: [], now: NOW, clockCampus: campus }), ...over };
}

function renderList(campus: RunsheetCampusCode, rows: ServiceRowView[], campuses: RunsheetCampusCode[] = [campus]) {
  return render(
    <ServicesScreen
      data={{ ...fixtureData(), groups: groupServices(rows), campuses, initialCampus: campus, canPlan: false, planning: [] }}
      serviceActions={fixtureServiceActions()}
      templateActions={fixtureTemplateActions}
      now={NOW}
    />,
  );
}

const PRAYER = 'Global Prayer Night // December 17, 2026 // 6PM';
const OTHER = 'MNL Presence // December 16, 2026 // 7PM';
const link = (id: number) => document.querySelector<HTMLAnchorElement>(`a[href="/services/${id}"]`)!;
const titles = () => Array.from(document.querySelectorAll('.v3-svcs-grp .v3-row-t'), (el) => el.textContent);

beforeEach(() => window.history.replaceState({}, '', '/services'));

describe('a Global row in the Services list', () => {
  it('is dark, carries the mark and reads in place among the other services', () => {
    renderList('MNL', [row(1, PRAYER, 'MNL', { meta: '6 activities, ends 6:30 PM' }), row(2, OTHER, 'MNL')]);
    expect(titles()).toEqual(['MNL Presence · 7PM', 'Global Prayer Night · 6PM']);
    expect(link(1)).toHaveClass('v3-lrow', 'v3-glb-row', 'v3-gm-ground');
    expect(link(1).querySelector('.v3-gm')).toHaveTextContent('Global');
    expect(link(1).querySelector('.v3-gm svg')).toHaveAttribute('aria-hidden', 'true');
    // The second line is the runsheet's own, in the short form; the mark already says Global.
    expect(link(1).querySelector('.v3-row-m')).toHaveTextContent(/^6 activities, ends 6:30PM$/);
    expect(link(1)).not.toHaveTextContent('MNL');
    expect(link(2)).not.toHaveClass('v3-glb-row');
    expect(link(2).querySelector('.v3-gm')).toBeNull();
  });

  it('shows the Manila time outside Manila', () => {
    renderList('BNE', [row(1, PRAYER, 'BNE')]);
    expect(titles()).toEqual(['Global Prayer Night · 8PM']);
    expect(link(1).querySelector('.v3-glb-mnl')).toHaveTextContent(/^6PM MNL$/);
  });

  it('is read on the clock of the campus chosen on the page', () => {
    renderList('MNL', [row(1, PRAYER, 'MNL')], ['MNL', 'SEL']);
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Seoul' }));
    expect(titles()).toEqual(['Global Prayer Night · 7PM']);
    expect(within(link(1)).getByText('6PM MNL')).toBeInTheDocument();
  });

  it('names its own day, under Today, while it runs past midnight', () => {
    renderList('MNL', [row(1, 'Global Watch Night // December 12, 2026 // 11PM', 'MNL', { group: 'today', runsPastMidnight: true, fromYesterday: true })]);
    expect(within(link(1)).getByRole('img', { name: 'Saturday 12 December' })).toBeInTheDocument();
  });

  it('keeps the flags of the row', () => {
    const base = row(1, PRAYER, 'MNL');
    renderList('MNL', [{ ...base, flags: { ...base.flags, youServe: true }, youServeRole: 'Prayer Team' }]);
    expect(link(1)).toHaveTextContent('You serve: Prayer Team');
  });

  it('is found by "global", whatever its name starts with (S4), and takes a word to press', () => {
    renderList('MNL', [
      row(1, PRAYER, 'MNL', { meta: '6 activities, ends 6:30PM' }),
      row(3, 'GLB Vision Sunday // December 27, 2026 // 10AM', 'MNL'),
      row(2, OTHER, 'MNL'),
    ]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'global' } });
    expect(titles()).toEqual(['Global Prayer Night · 6PM', 'GLB Vision Sunday · 10AM']);
  });
});
