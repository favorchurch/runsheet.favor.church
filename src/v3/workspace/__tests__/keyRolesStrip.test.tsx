/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import type { ComponentProps } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { FIXTURE_SONGS, fixturePlan, fixtureRoles } from '../fixtures/data';
import type { KeyRolesStripProps } from '../KeyRolesStrip';
import { ServiceWorkspace } from '../ServiceWorkspace';
import { StubGrid } from '@/v3/workspace/__fixtures__/stubGrid';

const STORE = 'runsheet.rosterStrip.v1';
const MNL = 'MNL // December 20, 2026 // 9AM';
const BNE = 'BNE // December 13, 2026 // 930AM';
const PLAN = fixturePlan({ canEdit: true });

type Props = KeyRolesStripProps;

// Loaded on use, so the workspace tests below still run, and fail, without the strip's own file.
function Strip(props: Props) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { KeyRolesStrip } = require('../KeyRolesStrip') as typeof import('../KeyRolesStrip');
  return <KeyRolesStrip {...props} />;
}

function strip(over: Partial<Props> = {}) {
  return (
    <Strip
      roles={PLAN.keyRoles}
      canEdit
      offline={false}
      rosterUrl={PLAN.rosterUrl}
      onChangeRole={() => undefined}
      service={MNL}
      activities={PLAN.activities}
      {...over}
    />
  );
}

const header = () => screen.getByRole('button', { name: /^Key roles/ });
const pickers = () => screen.queryAllByRole('button', { name: /\. Change$/ });
const platform = () => screen.getByRole('list', { name: 'Platform roles, from their rows' });

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  jest.useRealTimers();
});

describe('the line above the table', () => {
  it('counts the filled roles and names the unfilled ones, closed by default', () => {
    render(strip());
    expect(header()).toHaveAttribute('aria-expanded', 'false');
    expect(header()).toHaveTextContent('8 of 10 filled · Unfilled: Assistant Service Producers, Security Lead');
    expect(screen.queryByRole('list', { name: 'Key roles' })).not.toBeInTheDocument();
  });

  it('names nothing when every role is filled', () => {
    render(strip({ roles: PLAN.keyRoles.map((role) => ({ ...role, value: 'Mara Santos' })) }));
    expect(header()).toHaveTextContent('10 of 10 filled');
    expect(header()).not.toHaveTextContent('Unfilled');
  });

  it('remembers open and closed on the device', () => {
    const first = render(strip());
    fireEvent.click(header());
    expect(window.localStorage.getItem(STORE)).toBe('open');
    first.unmount();

    render(strip());
    expect(header()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(header());
    expect(window.localStorage.getItem(STORE)).toBe('closed');
    expect(header()).toHaveAttribute('aria-expanded', 'false');
  });

  it('lets a fixture fix open or closed whatever the device remembers', () => {
    window.localStorage.setItem(STORE, 'open');
    render(strip({ initialOpen: false }));
    expect(header()).toHaveAttribute('aria-expanded', 'false');
  });

  it('still opens when storage is blocked', () => {
    const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const first = render(strip());
    fireEvent.click(header());
    expect(header()).toHaveAttribute('aria-expanded', 'true');
    // The choice outlives a switch to the Timeline and back.
    first.unmount();
    render(strip());
    expect(header()).toHaveAttribute('aria-expanded', 'true');
    get.mockRestore();
    set.mockRestore();
  });
});

describe('when there is no Rock roster for the service', () => {
  const unlinked = fixtureRoles('not-linked');

  it('shows nothing on a campus Rock rosters', () => {
    const { container } = render(strip({ roles: unlinked, service: MNL, initialOpen: true }));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the typed names on a campus Rock does not roster, and says so', () => {
    render(strip({ roles: unlinked, service: BNE, campus: 'Brisbane', rosterUrl: undefined, initialOpen: true }));
    expect(screen.getByText('Brisbane roles are not linked to Rock. Names are typed here.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(pickers()).toHaveLength(10);
  });

  it('keeps the strip when only some roles are linked', () => {
    const some = unlinked.map((role, i) => (i === 0 ? { ...role, state: 'linked' as const } : role));
    render(strip({ roles: some }));
    expect(header()).toBeInTheDocument();
  });

  it('keeps the strip and warns when the roster could not be read', () => {
    render(strip({ roles: fixtureRoles('unavailable'), rosterUrl: undefined, initialOpen: true }));
    expect(screen.getByRole('status')).toHaveTextContent('The Rock roster could not be read.');
    expect(screen.getByRole('status')).toHaveTextContent('Roles can be changed again when Rock responds.');
    expect(pickers()).toHaveLength(0);
    expect(within(platform()).getAllByRole('button')).toHaveLength(5);
    expect(screen.queryByText(/From Rock roster/)).not.toBeInTheDocument();
  });

  it('does not promise a view-only person that roles can be changed again', () => {
    render(strip({ roles: fixtureRoles('unavailable'), canEdit: false, initialOpen: true }));
    expect(screen.getByRole('status')).not.toHaveTextContent('Roles can be changed again');
  });

  it('shows nothing when the plan has no key roles', () => {
    const { container } = render(strip({ roles: [], service: BNE }));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the open roster', () => {
  it('has a picker on each of the ten roles and the Rock roster link in the footer', () => {
    render(strip({ initialOpen: true }));
    expect(pickers()).toHaveLength(10);
    expect(screen.getByRole('link', { name: /^From Rock roster/ })).toHaveAttribute('href', PLAN.rosterUrl);
    expect(screen.getByText('Huddle, MC and Preacher come from their rows.')).toBeInTheDocument();
  });

  it.each<[string, Partial<Props>]>([
    ['a view-only person or a running service being read', { canEdit: false }],
    ['offline', { offline: true }],
    ['nothing can take the change', { onChangeRole: undefined }],
  ])('is plain text for %s', (_name, over) => {
    render(strip({ initialOpen: true, ...over }));
    expect(pickers()).toHaveLength(0);
    const list = screen.getByRole('list', { name: 'Key roles' });
    expect(list).toHaveTextContent('Service DirectorPaolo Reyes');
    expect(list).toHaveTextContent('Security LeadUnfilled');
  });

  it('says why only when an editor is offline', () => {
    const view = render(strip({ initialOpen: true, offline: true }));
    expect(screen.getByText(/Roles cannot be changed offline/)).toBeInTheDocument();
    view.rerender(strip({ initialOpen: true, offline: true, canEdit: false }));
    expect(screen.queryByText(/Roles cannot be changed offline/)).not.toBeInTheDocument();
    view.rerender(strip({ initialOpen: true, offline: false }));
    expect(screen.queryByText(/Roles cannot be changed offline/)).not.toBeInTheDocument();
  });

  it('reads the five platform roles from their rows and leaves Wrap/Up out', () => {
    render(strip({ initialOpen: true }));
    expect(within(platform()).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Runsheet HuddleMara Santos',
      'Huddle HypePaolo Reyes',
      'MC 1Liza Ramos',
      'MC 2Migs Fernandez',
      'PreacherPtr. Noel Aquino',
    ]);
  });

  it('can still be jumped to when its row has nobody on it', () => {
    const activities = PLAN.activities.map((a) => (a.titleText === 'Sermon' ? { ...a, people: [] } : a));
    render(strip({ initialOpen: true, activities }));
    expect(screen.getByRole('button', { name: 'Preacher: nobody. Show in the table' })).toHaveTextContent('Preacher–');
  });

  it('shows a dash, not a button, for a platform role with no row', () => {
    render(strip({ initialOpen: true, activities: [] }));
    expect(within(platform()).queryAllByRole('button')).toHaveLength(0);
    expect(within(platform()).getAllByRole('listitem')[0]).toHaveTextContent('Runsheet Huddle–');
  });
});

describe('a platform role', () => {
  function inTable() {
    const view = render(
      <div className="v3-ws-bulk">
        {strip({ initialOpen: true })}
        <div className="v3-bk-wrap">
          <table className="v3-bk-grid">
            <thead />
            <tbody>
              {PLAN.activities.map((activity) => (
                <tr key={activity.id} data-testid={activity.titleText}>
                  <td>
                    <span data-start={activity.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>,
    );
    const frame = view.container.querySelector<HTMLElement>('.v3-bk-wrap')!;
    const scrollTo = jest.fn();
    frame.scrollTo = scrollTo;
    frame.scrollTop = 100;
    const at = (el: Element, top: number, height = 0) => {
      el.getBoundingClientRect = () => ({ top, height }) as DOMRect;
    };
    at(frame, 200);
    at(frame.querySelector('thead')!, 200, 44);
    at(screen.getByTestId('Sermon'), 700);
    return { view, scrollTo };
  }

  it('brings its row under the column headers and marks it for 1.8s', () => {
    jest.useFakeTimers();
    const { scrollTo } = inTable();
    fireEvent.click(screen.getByRole('button', { name: 'Preacher: Ptr. Noel Aquino. Show in the table' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 100 + 700 - 200 - 44, behavior: 'smooth' });
    expect(screen.getByTestId('Sermon')).toHaveAttribute('data-kr-jump');
    act(() => void jest.advanceTimersByTime(1799));
    expect(screen.getByTestId('Sermon')).toHaveAttribute('data-kr-jump');
    act(() => void jest.advanceTimersByTime(1));
    expect(screen.getByTestId('Sermon')).not.toHaveAttribute('data-kr-jump');
  });

  it('brings its row under the notice strip, the position bar and the headings (issue 520, A5)', () => {
    const { view, scrollTo } = inTable();
    const frame = view.container.querySelector<HTMLElement>('.v3-bk-wrap')!;
    for (const [name, height] of [['v3-bk-strip', 40], ['v3-bk-top', 8]] as const) {
      const part = frame.appendChild(document.createElement('div'));
      part.className = name;
      part.getBoundingClientRect = () => ({ top: 200, height }) as DOMRect;
    }
    fireEvent.click(screen.getByRole('button', { name: /^Preacher:/ }));
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 100 + 700 - 200 - (40 + 8 + 44) }));
  });

  it('jumps without animation when the device asks for less motion', () => {
    const original = window.matchMedia;
    window.matchMedia = jest.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;
    const { scrollTo } = inTable();
    fireEvent.click(screen.getByRole('button', { name: /^Preacher:/ }));
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }));
    window.matchMedia = original;
  });

  it('animates when the device does not ask for less motion', () => {
    const original = window.matchMedia;
    const matchMedia = jest.fn(() => ({ matches: false }));
    window.matchMedia = matchMedia as unknown as typeof window.matchMedia;
    const { scrollTo } = inTable();
    fireEvent.click(screen.getByRole('button', { name: /^Preacher:/ }));
    expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
    window.matchMedia = original;
  });

  it('moves the mark to the next role pressed, with a full 1.8s of its own', () => {
    jest.useFakeTimers();
    inTable();
    fireEvent.click(screen.getByRole('button', { name: /^Preacher:/ }));
    act(() => void jest.advanceTimersByTime(1000));
    fireEvent.click(screen.getByRole('button', { name: /^MC 1:/ }));
    expect(screen.getByTestId('Sermon')).not.toHaveAttribute('data-kr-jump');
    act(() => void jest.advanceTimersByTime(1000));
    expect(screen.getByTestId('MC1')).toHaveAttribute('data-kr-jump');
  });
});

describe('in the workspace', () => {
  const RUNSHEET: ServicePlan = { ...PLAN, name: MNL };
  const save = jest.fn();

  type Over = Partial<ComponentProps<typeof ServiceWorkspace>>;

  const props = (plan: ServicePlan, over: Over) => ({
    plan,
    title: 'Sunday Service',
    time: '9:00 AM',
    sub: 'Manila',
    offline: false,
    onChangeRole: () => undefined,
    renderBulk: () => <StubGrid />,
    onLayoutChange: () => undefined,
    layout: 'bulk' as const,
    initial: { disclosures: ['roles' as const] },
    actions: {} as ComponentProps<typeof ServiceWorkspace>['actions'],
    ...over,
  });

  const workspace = (over: Over = {}, plan = RUNSHEET) => render(<ServiceWorkspace {...props(plan, over)} />);

  /** The workspace with the real grid, as the route gives it. */
  function WithGrid({ plan }: { plan: ServicePlan }) {
    const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, initial: { layout: 'bulk' } });
    return <ServiceWorkspace {...props(plan, {})} actions={plan.canEdit ? props(plan, {}).actions : undefined} {...editing} />;
  }

  it('sits between the header and the grid in Bulk edit, open roster and all', () => {
    const { container } = workspace();
    const line = container.querySelector('.v3-kr')!;
    expect(line.previousElementSibling).toBe(container.querySelector('header'));
    expect(line.compareDocumentPosition(screen.getByText('grid')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pickers()).toHaveLength(10);
  });

  it('shows a view-only person the same line above the Table, as plain text', () => {
    const { container } = workspace({ actions: undefined }, { ...fixturePlan({ canEdit: false }), name: MNL });
    expect(container.querySelector('.v3-kr')).toBeInTheDocument();
    expect(pickers()).toHaveLength(0);
  });

  it('reads the platform roles from the rows the table shows, edits and all', async () => {
    const sermon = RUNSHEET.activities.find((row) => row.titleText === 'Sermon')!.id;
    // An edit of the Table is a change of the draft: not stored, and on screen at once.
    workspace({
      draft: {
        identity: null,
        tabs: null,
        send: () => Promise.reject(new Error('Nothing is saved here.')),
        onReady: ({ controller }) => void controller.apply({ kind: 'set', id: sermon, field: 'PLATFORM', value: 'Ben Cruz' }),
      },
    });
    expect(await screen.findByRole('button', { name: 'Preacher: Ben Cruz. Show in the table' })).toBeInTheDocument();
  });

  it('names no campus on a Global runsheet, whose campus time is only the viewer clock', () => {
    workspace(
      { globalTime: { campusName: 'Manila', shiftMinutes: 0 } as ComponentProps<typeof ServiceWorkspace>['globalTime'] },
      { ...RUNSHEET, name: 'Global // December 20, 2026 // 9AM', keyRoles: fixtureRoles('not-linked') },
    );
    expect(screen.getByText('These roles are not linked to Rock. Names are typed here.')).toBeInTheDocument();
  });

  it('is not on the Timeline', () => {
    const { container } = workspace({ layout: 'timeline' });
    expect(container.querySelector('.v3-kr')).not.toBeInTheDocument();
  });

  it.each([
    ['open', 'true'],
    ['closed', 'false'],
    [null, 'false'],
  ])('opens as the device remembers it (stored: %s) on the real route', (stored, expanded) => {
    if (stored) window.localStorage.setItem(STORE, stored);
    workspace({ initial: undefined });
    expect(header()).toHaveAttribute('aria-expanded', expanded);
  });

  it('follows the runsheet campus: hidden for Manila with no Rock roster, shown for Brisbane', () => {
    const roles = fixtureRoles('not-linked');
    const manila = workspace({}, { ...RUNSHEET, keyRoles: roles });
    expect(manila.container.querySelector('.v3-kr')).not.toBeInTheDocument();
    manila.unmount();
    workspace({ campus: 'Brisbane' }, { ...RUNSHEET, name: BNE, keyRoles: roles });
    expect(screen.getByText('Brisbane roles are not linked to Rock. Names are typed here.')).toBeInTheDocument();
  });

  it('adds a person from the role team through a cell and tells the workspace', async () => {
    const onChangeRole = jest.fn();
    workspace({ onChangeRole, roleOptions: { 'Worship Leaders': ['Ana Lopez', 'Mara Santos'] } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Worship Leaders: Ana Lopez. Change' })));
    const dialog = screen.getByRole('dialog', { name: 'Worship Leaders' });
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Mara Santos' })));
    expect(onChangeRole).toHaveBeenCalledWith('Worship Leaders', 'Ana Lopez, Mara Santos', [
      { personId: 1, name: 'Ana Lopez' },
      { personId: 2, name: 'Mara Santos' },
    ]);
  });

  it.each([
    ['a planner', true],
    ['a view-only person', false],
  ])('brings the real table row of a platform role into view for %s', (_who, canEdit) => {
    const { container } = render(<WithGrid plan={{ ...fixturePlan({ canEdit }), name: MNL }} />);
    const scrollTo = jest.fn();
    container.querySelector<HTMLElement>('.v3-bk-wrap')!.scrollTo = scrollTo;
    fireEvent.click(screen.getByRole('button', { name: 'Preacher: Ptr. Noel Aquino. Show in the table' }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    const marked = container.querySelectorAll('tr[data-kr-jump]');
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent('Sermon');
  });
});

describe('the Aa text size', () => {
  const sheet = (file: string) => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = (file: string) =>
    Array.from(sheet(file).matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
      selectors: selectors.split(',').map((selector) => selector.trim()),
      body,
    }));

  it('scales the strip header, cells and footer with the table', () => {
    const scaled = rules('../../type-controls/type-controls.css').find((rule) => /--t-s:\s*calc\(.*var\(--tc,/.test(rule.body));
    // The strip is inside .v3-bk, the grid's frame (issue 520, tableScroll.test.tsx), which scales all it holds.
    expect(scaled?.selectors).toContain('.v3 .v3-bk');
    expect(scaled?.body).toMatch(/--t-xs:\s*calc\(.*var\(--tc,/);

    const styles = rules('../workspace.css');
    for (const [selector, token] of [
      ['.v3 .v3-kr .v3-ws-disc-h', '--t-s'],
      ['.v3 .v3-rp-cell-r', '--t-xs'],
      ['.v3 .v3-rp-cell-v', '--t-s'],
      ['.v3 .v3-kr-foot', '--t-xs'],
    ]) {
      const body = styles.filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body).join('');
      expect([selector, body.match(/font-size:[^;]+/)?.[0]]).toEqual([selector, `font-size: var(${token})`]);
    }
  });
});

describe('when the screen is short of height', () => {
  const css = fs.readFileSync(path.join(__dirname, '../workspace.css'), 'utf8');
  // rules under no media query, so they hold at every height and text size
  const always = css.replace(/@media[^{]*\{[\s\S]*?\n\}/g, '');
  const phone = css.split('@media (max-width: 599px), (max-height: 560px) {')[1]?.split('\n}')[0] ?? '';

  it('caps the open strip on a phone at 46% of the screen', () => {
    expect(phone).toMatch(/\.v3-kr \.v3-ws-disc-b \{\s*max-height: 46dvh;/);
  });

  it('lets the open strip give way and scroll where it is not part of the table scroll (Cards and other places)', () => {
    expect(always).toMatch(/\.v3 \.v3-kr > \.v3-ws-disc \{\s*display: flex;\s*flex-direction: column;\s*min-height: 0;/);
    expect(always).toMatch(/\.v3-kr \.v3-ws-disc-b \{\s*min-height: 0;[^}]*overflow: auto;/);
  });

  it('neither gives the table a floor nor hides the strip for a keyboard: both are in one scroll (issue 520)', () => {
    expect(css).not.toMatch(/\.v3-kr ~ \.v3-bk/);
    expect(css).not.toMatch(/\[data-kb\][^{}]*\.v3-kr/);
  });

  it('draws the mark on a row a platform role jumped to', () => {
    expect(css).toMatch(/\.v3-ws-bulk tr\[data-kr-jump\] > \* \{\s*box-shadow:/);
  });
});

describe('the separator dot in the footer', () => {
  const css = fs.readFileSync(path.join(__dirname, '../workspace.css'), 'utf8');

  /** Lays the footer out with its second part on the line below the first, or both on one line. */
  function layOut(secondOnNextLine: boolean) {
    return jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const second = this.tagName === 'SPAN' && (this.textContent ?? '').startsWith('Huddle');
      const top = second && secondOnNextLine ? 40 : 0;
      return { x: 0, y: top, top, bottom: top + 20, left: 0, right: 200, width: 200, height: 20, toJSON: () => ({}) } as DOMRect;
    });
  }

  afterEach(() => jest.restoreAllMocks());

  it('hides the dot when the footer wraps, so it is never left alone at a line end or start', () => {
    layOut(true);
    const { container } = render(strip({ initialOpen: true }));
    expect(container.querySelector('.v3-kr-foot')).toHaveAttribute('data-kr-wrapped');
  });

  it('keeps the dot showing while both parts share a line', () => {
    layOut(false);
    const { container } = render(strip({ initialOpen: true }));
    expect(container.querySelector('.v3-kr-foot')).not.toHaveAttribute('data-kr-wrapped');
    expect(container.querySelector('.v3-kr-sep')).toBeInTheDocument();
  });

  it('hides the dot with a rule keyed on the footer attribute', () => {
    expect(css).toMatch(/\.v3 \.v3-kr-foot\[data-kr-wrapped\] \.v3-kr-sep \{\s*display: none;/);
  });
});
