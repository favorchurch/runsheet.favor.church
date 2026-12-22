/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { fixturePlan, fixtureRoles } from '../fixtures/data';
import { KeyRolesStrip } from '../KeyRolesStrip';
import { ServiceWorkspace } from '../ServiceWorkspace';

const STORE = 'runsheet.rosterStrip.v1';
const MNL = 'MNL // December 20, 2026 // 9AM';
const BNE = 'BNE // December 13, 2026 // 930AM';
const PLAN = fixturePlan({ canEdit: true });

type Props = ComponentProps<typeof KeyRolesStrip>;

function strip(over: Partial<Props> = {}) {
  return (
    <KeyRolesStrip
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
    render(strip());
    fireEvent.click(header());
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
          <table>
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
  const workspace = (over: Partial<ComponentProps<typeof ServiceWorkspace>> = {}, plan = PLAN) =>
    render(
      <ServiceWorkspace
        plan={{ ...plan, name: MNL }}
        title="Sunday Service"
        time="9:00 AM"
        sub="Manila"
        offline={false}
        onChangeRole={() => undefined}
        renderBulk={() => <p>grid</p>}
        onLayoutChange={() => undefined}
        layout="bulk"
        initial={{ disclosures: ['roles'] }}
        actions={{} as ComponentProps<typeof ServiceWorkspace>['actions']}
        {...over}
      />,
    );

  it('sits between the header and the grid in Bulk edit, open roster and all', () => {
    const { container } = workspace();
    const line = container.querySelector('.v3-kr')!;
    expect(line.previousElementSibling).toBe(container.querySelector('header'));
    expect(line.compareDocumentPosition(screen.getByText('grid')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pickers()).toHaveLength(10);
  });

  it('shows a view-only person the same line above the Table, as plain text', () => {
    const { container } = workspace({ actions: undefined }, fixturePlan({ canEdit: false }));
    expect(container.querySelector('.v3-kr')).toBeInTheDocument();
    expect(pickers()).toHaveLength(0);
  });

  it('is not on the Timeline', () => {
    const { container } = workspace({ layout: 'timeline' });
    expect(container.querySelector('.v3-kr')).not.toBeInTheDocument();
  });

  it('opens the role picker from a cell', async () => {
    workspace();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Worship Leaders: Ana Lopez. Change' })));
    expect(screen.getByRole('dialog', { name: 'Worship Leaders' })).toBeInTheDocument();
  });
});
