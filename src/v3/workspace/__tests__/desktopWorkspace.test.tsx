/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { dayTabs, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { fixtureActions, fixturePlan } from '../fixtures/data';
import { isRoleFilled, noteLine, notesColumnLabel, teamView, teamsWithNotes } from '../model';
import { SIDE_PREF_BOOT, SIDE_PREF_KEY } from '../sidePreference';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import { WorkspaceSkeleton } from '../states';
import { StubGrid } from '@/v3/workspace/__fixtures__/stubGrid';

/* Issue 330 (Gold Stamped Rev 1): the right column's persisted collapse, the wide row's notes column and
   column names, and the loading skeleton's shape. Layout itself (which row form shows) is CSS: see
   rowTightening.test.ts. */

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

function Workspace({ plan, ...props }: Partial<ServiceWorkspaceProps> & { plan: ServicePlan }) {
  const compare = useCompareSet({ plan, api: fixtureServiceApi(), now: FIXTURE_NOW, offline: false });
  return <ServiceWorkspace {...HEADING} offline={false} {...props} plan={plan} compare={compare} />;
}

function setup(over: Partial<ServiceWorkspaceProps> = {}, plan: ServicePlan = fixturePlan({ canEdit: true })) {
  return render(
    <Workspace
      plan={plan}
      actions={plan.canEdit ? fixtureActions(plan) : undefined}
      renderBulk={() => <StubGrid />}
      onLayoutChange={() => undefined}
      layout="timeline"
      {...over}
    />,
  );
}

const hide = () => screen.getByRole('button', { name: 'Hide Key roles and Preacher notes' });
const show = () => screen.getByRole('button', { name: 'Show Key roles and Preacher notes' });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.documentElement.removeAttribute('data-ws-side');
  window.history.replaceState(null, '', '/services/2291');
});

describe('the right column collapse (issue 330)', () => {
  it('is one toggle at the end of the second bar, pressed while the column is open, with the fill count when collapsed', () => {
    const plan = fixturePlan({ canEdit: true });
    setup({}, plan);
    const bar = document.querySelector('.v3-wsbar')!;
    const toggle = hide();
    expect(bar.lastElementChild).toBe(toggle);
    expect(toggle.previousElementSibling).toHaveClass('v3-wsbar-div');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveAttribute('title', 'Hide Key roles and Preacher notes');
    const filled = plan.keyRoles.filter(isRoleFilled).length;
    expect(toggle.querySelector('.v3-wsbar-det-l')).toHaveTextContent(`Key roles ${filled} of ${plan.keyRoles.length}`);

    toggle.focus();
    fireEvent.click(toggle);
    expect(show()).toHaveAttribute('aria-pressed', 'false');
    // The toggle keeps focus after it acts.
    expect(show()).toHaveFocus();
    expect(document.documentElement).toHaveAttribute('data-ws-side', 'closed');
    expect(window.localStorage.getItem(SIDE_PREF_KEY)).toBe('collapsed');
  });

  it('is remembered on the device across reloads and services; open is the default', () => {
    setup();
    fireEvent.click(hide());
    cleanup();
    // Another service, a fresh mount (a reload reads the same storage).
    setup({}, fixturePlan({ canEdit: false, channelId: 2292 }));
    expect(show()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(show());
    expect(window.localStorage.getItem(SIDE_PREF_KEY)).toBeNull();
    expect(document.documentElement).not.toHaveAttribute('data-ws-side');
    cleanup();
    setup();
    expect(hide()).toHaveAttribute('aria-pressed', 'true');
  });

  it('applies before paint: the boot script sets the attribute the stylesheet reads', () => {
    window.localStorage.setItem(SIDE_PREF_KEY, 'collapsed');
    new Function(SIDE_PREF_BOOT)();
    expect(document.documentElement).toHaveAttribute('data-ws-side', 'closed');
    window.localStorage.setItem(SIDE_PREF_KEY, 'something else');
    document.documentElement.removeAttribute('data-ws-side');
    new Function(SIDE_PREF_BOOT)();
    expect(document.documentElement).not.toHaveAttribute('data-ws-side');
  });

  it('is not offered in Bulk edit, in compare or while the editor holds that column; an empty runsheet keeps it with the right column', async () => {
    const bulk = setup({ layout: 'bulk' });
    expect(screen.queryByRole('button', { name: /Key roles and Preacher notes/ })).not.toBeInTheDocument();
    bulk.unmount();

    setup({}, sourcePlan(true));
    await dayTabs();
    pressCompare('11:00 AM');
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /Key roles and Preacher notes/ })).not.toBeInTheDocument();
    cleanup();

    setup({}, fixturePlan({ canEdit: true, empty: true }));
    expect(screen.getByRole('button', { name: /Key roles and Preacher notes/ })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Service context' })).toBeInTheDocument();
    expect(screen.getByText('No activities yet')).toBeInTheDocument();
    cleanup();

    const plan = fixturePlan({ canEdit: true });
    setup({ renderEditor: (activity) => <p>Editing {activity.titleText}</p>, initialEditingId: plan.activities[0].id }, plan);
    expect(screen.getByText('Editing Runsheet Huddle')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Key roles and Preacher notes/ })).not.toBeInTheDocument();
  });

  it('is offered to view-only people too', () => {
    setup({ renderBulk: undefined, onLayoutChange: undefined }, fixturePlan({ canEdit: false }));
    expect(hide()).toBeInTheDocument();
  });
});

describe('the wide row notes column (issue 330)', () => {
  const row = (title: string) => {
    const li = [...document.querySelectorAll<HTMLLIElement>('.v3-ws-list > li')].find((el) => el.querySelector('.v3-act-title')?.textContent === title);
    if (!li) throw new Error('no activity ' + title);
    return li;
  };

  it('names its columns in a row hidden from assistive tech: Time, Activity, then Notes or the view', () => {
    setup();
    const cols = document.querySelector('.v3-ws-cols')!;
    expect(cols).toHaveAttribute('aria-hidden', 'true');
    expect([...cols.children].map((el) => el.textContent)).toEqual(['Time', 'Activity', 'Notes']);
    expect(notesColumnLabel(teamView('band'))).toBe('Band notes');
    expect(notesColumnLabel(teamView('platform'))).toBe('MC talking points');
  });

  it('View = All: the MC talking points as one line, then the teams that have a note, in team order', () => {
    setup();
    const mc2 = row('MC2').querySelector('.v3-act-notes')!;
    expect(mc2.querySelector('.v3-act-mc')).toHaveTextContent('MC talking points: Pray out of worship · Tithes and offerings · New people welcome · Next steps: Grow Class starts 10 January');
    expect(mc2.querySelector('.v3-act-teams')).toHaveTextContent('Notes for Band, Screens, Broadcast, Lighting, Audio');
    // No talking points and no team notes: the column is empty.
    const doors = row('Doors Open').querySelector('.v3-act-notes')!;
    expect(doors.querySelector('.v3-act-mc')).toBeNull();
    expect(doors.querySelector('.v3-act-teams')).toHaveTextContent('Notes for Screens, Broadcast, Lighting, Audio');
  });

  it("a team view: that team's note, or a dash named for it; the stacked line stays for narrow screens", () => {
    setup({ initial: { view: 'band' } });
    expect([...document.querySelector('.v3-ws-cols')!.children].map((el) => el.textContent)).toEqual(['Time', 'Activity', 'Band notes']);
    expect(row('Fast Songs').querySelector('.v3-act-notes .v3-act-note')).toHaveTextContent('Band: Electric guitar lead, full band');
    expect(within(row('Sermon')).getByRole('img', { name: 'No Band note' })).toHaveTextContent('—');
    // The stacked row's team line is still rendered; the stylesheet shows one form or the other.
    expect(row('Fast Songs').querySelector('.v3-act-sub')).toHaveTextContent('Band: Electric guitar lead, full band');
  });

  it('Platform: the MC talking points, with a dash where there are none', () => {
    setup({ initial: { view: 'platform' } });
    expect(row('MC1').querySelector('.v3-act-note')).toHaveTextContent('MC talking points: Welcome and invite for prayer.');
    expect(within(row('Fast Songs')).getByRole('img', { name: 'No MC talking points note' })).toBeInTheDocument();
  });

  it('keeps the songs on their own line for the wide activity column', () => {
    const plan = fixturePlan({ canEdit: true });
    setup({ songs: { [plan.activities[5].id]: [{ id: 's1', title: 'Way Maker' }, { id: 's2', title: 'Goodness' }] } }, plan);
    expect(row('Fast Songs').querySelector('.v3-act-wsub')).toHaveTextContent('Way Maker · Goodness');
  });

  it('an open activity shows its details once: the preview lines go while it is open and come back when it closes', () => {
    setup();
    const mc2 = row('MC2');
    const header = within(mc2).getByRole('button', { expanded: false });
    expect(mc2.querySelector('.v3-act-sub')).toHaveTextContent('Pray out of worship');
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(header).not.toHaveTextContent('Pray out of worship');
    expect(mc2.querySelector('.v3-act-sub')).toBeNull();
    // The wide row's notes cell stays, empty, so the chevron keeps its column.
    expect(mc2.querySelector('.v3-act-notes')).toBeEmptyDOMElement();
    expect(within(mc2).getAllByText(/Pray out of worship/)).toHaveLength(1);
    expect(mc2.querySelector('.v3-act-b')).toHaveTextContent('Pray out of worship');
    fireEvent.click(header);
    expect(mc2.querySelector('.v3-act-sub')).toHaveTextContent('Pray out of worship');
    expect(mc2.querySelector('.v3-act-mc')).toHaveTextContent('Pray out of worship');
  });

  it("an open activity drops the songs line and the team's note line too, for view-only people as well", () => {
    const plan = fixturePlan({ canEdit: false });
    setup({ initial: { view: 'band', expanded: [plan.activities[5].id] }, songs: { [plan.activities[5].id]: [{ id: 's1', title: 'Way Maker' }] } }, plan);
    const fast = row('Fast Songs');
    expect(fast.querySelector('.v3-act-sub')).toBeNull();
    expect(fast.querySelector('.v3-act-wsub')).toBeNull();
    expect(fast.querySelector('.v3-act-notes')).toBeEmptyDOMElement();
    expect(within(fast).getAllByText('Way Maker')).toHaveLength(1);
    expect(within(fast).getAllByText(/Electric guitar lead, full band/)).toHaveLength(1);
  });

  it('an open activity says what the chosen team has no note for (issue 506)', () => {
    const open = (view: 'band' | 'platform' | 'all', title: string) => {
      cleanup();
      setup({ initial: { view } });
      fireEvent.click(within(row(title)).getByRole('button', { expanded: false }));
      return row(title).querySelector('.v3-act-b')!;
    };
    expect(open('band', 'Sermon')).toHaveTextContent('No Band note.');
    expect(open('band', 'Fast Songs')).not.toHaveTextContent('No Band note');
    expect(open('all', 'Sermon')).not.toHaveTextContent(/No .* note/);
    expect(open('platform', 'Fast Songs')).toHaveTextContent('No MC talking points.');
    expect(open('platform', 'MC1')).not.toHaveTextContent('No MC talking points');
  });

  it('reads notes as one line', () => {
    expect(noteLine('<ul><li>One</li><li>Two</li></ul>')).toBe('One · Two');
    expect(noteLine('- First\n- Second')).toBe('First · Second');
    expect(noteLine('')).toBe('');
    expect(teamsWithNotes({ teamNotes: [{ key: 'AUDIO', label: 'Audio', value: 'x' }, { key: 'MAININSTRUMENT', label: 'Main', value: 'y' }] })).toEqual(['Band', 'Audio']);
  });
});

describe('loading and empty (issue 330)', () => {
  it('loads in the final row shape: a notes bar for wide rows, a skeleton right column, the second bar with only the layout icons', () => {
    render(<WorkspaceSkeleton />);
    const rows = document.querySelectorAll('.v3-ws-sk-list li');
    expect(rows).toHaveLength(7);
    expect(rows[0].querySelectorAll(':scope > span')).toHaveLength(3);
    expect(document.querySelector('.v3-ws-sk-side')).toHaveAttribute('aria-hidden', 'true');
    const bar = document.querySelector('.v3-ws-sk-bar')!;
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar.querySelectorAll('.v3-wsbar-li')).toHaveLength(2);
    expect(bar.querySelector('button')).toBeNull();
  });

  it('says "No activities yet" with Add activity for planners, and what is there for viewers', () => {
    setup({}, fixturePlan({ canEdit: true, empty: true }));
    expect(screen.getByText('No activities yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    cleanup();
    setup({}, fixturePlan({ canEdit: false, empty: true }));
    expect(screen.getByText('Nothing has been added to this runsheet yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
  });
});
