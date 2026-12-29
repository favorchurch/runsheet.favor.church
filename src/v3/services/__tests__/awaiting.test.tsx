/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AWAITING_COOKIE, awaitingCookie, awaitingShownIn, isAwaitingShown } from '../awaiting/preference';
import { AWAITING_NOW, AwaitingServices, awaitingData, type AwaitingScene } from '../fixtures/AwaitingFixtures';
import { fixtureServiceActions, fixtureTemplateActions } from '../fixtures/data';
import { ServicesScreen } from '../ServicesScreen';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: jest.fn() }),
  usePathname: () => '/services',
}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/templates/templates.css', () => ({}));
jest.mock('@/v3/ui/mini-loading.css', () => ({}));
jest.mock('../services.css', () => ({}));

const show = (scene: AwaitingScene = {}) => render(<AwaitingServices {...scene} />);
const rows = () => [...document.querySelectorAll<HTMLElement>('.v3-svcs-grp li')];
const titled = (title: string) => rows().filter((row) => row.querySelector('.v3-row-t')?.textContent === title);
const waiting = () => rows().filter((row) => row.querySelector('.v3-aw-mark'));
const toggle = () => screen.getByRole('switch', { name: /Show without a runsheet/ });
const pill = (row: HTMLElement) => row.querySelector('.v3-pill');

beforeEach(() => {
  document.cookie = awaitingCookie(true);
  window.history.replaceState({}, '', '/services');
});

describe('events without a runsheet in the Services list', () => {
  it('stand in their place by date, marked, and open nothing for a viewer', () => {
    show();
    const [prayer] = titled('Global Prayer Night · 6PM');
    expect(prayer).toHaveTextContent('No runsheet yet');
    expect(prayer.querySelector('.v3-gm')).toHaveTextContent('Global');
    expect(prayer.firstElementChild).toHaveClass('v3-gm-ground');
    const order = rows().map((row) => row.querySelector('.v3-row-t')!.textContent);
    const at = order.indexOf('Global Prayer Night · 6PM');
    expect(order.slice(at - 1, at + 2)).toEqual(['MNL Prayer Night · 7PM', 'Global Prayer Night · 6PM', 'MNL Prayer Night · 7PM']);
    for (const row of waiting()) expect(within(row).queryByRole('button') ?? within(row).queryByRole('link')).toBeNull();
    expect(document.querySelector('a[href*="/services/-"]')).toBeNull();
  });

  it.each([['BNE', '8PM'], ['SEL', '7PM']] as const)('show the Global event on the clock of %s with the Manila time', (campus, time) => {
    show({ campus });
    expect(titled(`Global Prayer Night · ${time}`)[0]).toHaveTextContent('6PM MNL');
  });

  it('are read on the clock of the campus chosen on the page', () => {
    show({ editor: true });
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    expect(rows()).toHaveLength(1);
    expect(titled('Global Prayer Night · 8PM')).toHaveLength(1);
  });

  it('are not counted as services that can be opened', () => {
    show({ editor: true });
    expect(screen.getByText('6 services you can open')).toBeInTheDocument();
  });

  it('are all a campus lists when nothing else is coming up', () => {
    show({ campus: 'SEL', bare: true });
    expect(rows()).toHaveLength(1);
    expect(screen.queryByText(/No upcoming services/)).not.toBeInTheDocument();
  });

  it('leave a list of their day once it is over, and never go to Archived', () => {
    const data = awaitingData({ editor: true, bare: true });
    render(
      <ServicesScreen data={data} serviceActions={fixtureServiceActions()} templateActions={fixtureTemplateActions} now={new Date('2027-01-21T09:00:00+08:00')} />,
    );
    // Its row was made for another day's clock, so it is read again when the page shows another campus.
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    expect(rows()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    expect(rows()).toHaveLength(0);
  });

  it('are found by what they are', () => {
    show();
    const box = screen.getByRole('searchbox', { name: 'Filter services' });
    fireEvent.change(box, { target: { value: 'no runsheet yet crowne' } });
    expect(new Set(rows().map((row) => row.querySelector('.v3-row-t')!.textContent!.split(' · ')[0]))).toEqual(new Set(['MNL Crowne']));
    fireEvent.change(box, { target: { value: 'wednesday' } });
    expect(titled('Global Prayer Night · 6PM')).toHaveLength(1);
    expect(rows()).toHaveLength(1);
  });
});

describe('the switch', () => {
  it('starts on, hides every row without a runsheet, and is remembered on the device', () => {
    const { unmount } = show();
    const all = rows().length;
    expect(toggle()).toHaveAttribute('aria-checked', 'true');
    expect(toggle()).toHaveTextContent(String(waiting().length));
    fireEvent.click(toggle());
    expect(waiting()).toHaveLength(0);
    expect(rows()).toHaveLength(6);
    expect(document.cookie).toContain(`${AWAITING_COOKIE}=hidden`);
    unmount();
    show();
    expect(toggle()).toHaveAttribute('aria-checked', 'false');
    expect(rows()).toHaveLength(6);
    fireEvent.click(toggle());
    expect(rows()).toHaveLength(all);
    expect(document.cookie).not.toContain(AWAITING_COOKIE);
  });

  it('is not there when every event has its runsheet, nor in Archived', () => {
    const data = { ...awaitingData({ editor: true }), awaiting: [] };
    render(<ServicesScreen data={data} serviceActions={fixtureServiceActions()} templateActions={fixtureTemplateActions} now={AWAITING_NOW} />);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('reads its cookie', () => {
    expect(isAwaitingShown(undefined)).toBe(true);
    expect(isAwaitingShown('hidden')).toBe(false);
    expect(awaitingShownIn(`a=1; ${AWAITING_COOKIE}=hidden; b=2`)).toBe(false);
    expect(awaitingShownIn('a=1')).toBe(true);
  });
});

describe('starting a runsheet from its row', () => {
  it('opens the Global create sheet with the event, on the clock of the row', async () => {
    show({ editor: true, campus: 'BNE' });
    fireEvent.click(screen.getByRole('button', { name: 'Create runsheet for Global Prayer Night · 8PM, Wed 20 Jan' }));
    const dialog = await screen.findByRole('dialog', { name: 'New Global runsheet' });
    expect(dialog).toHaveTextContent('Wed 20 Jan 2027 · 8PM to 8:30PM BNE');
    expect(dialog).toHaveTextContent('6PM to 6:30PM MNL');
    expect(within(dialog).getByRole('combobox', { name: 'Start from' })).toBeInTheDocument();
  });

  it('opens the New service sheet filled in with a campus event', async () => {
    show({ editor: true });
    fireEvent.click(screen.getByRole('button', { name: 'Create runsheet for MNL Team Advance · 10AM, Sat 23 Jan' }));
    const dialog = await screen.findByRole('dialog', { name: 'New service' });
    await waitFor(() => expect(within(dialog).getByLabelText('Date')).toHaveValue('2027-01-23'));
    expect(within(dialog).getByLabelText('Type')).toHaveValue('events');
  });

  const offered = (data: ReturnType<typeof awaitingData>) => {
    render(
      <ServicesScreen
        data={data}
        serviceActions={fixtureServiceActions()}
        templateActions={fixtureTemplateActions}
        now={AWAITING_NOW}
        global={{ data: { events: [], canCreate: true, templates: [], viewerZone: 'MNL' }, actions: { createGlobalRunsheet: jest.fn() } }}
      />,
    );
    return screen.queryAllByRole('button', { name: /^Create runsheet for/ }).map((button) => button.getAttribute('aria-label') ?? button.textContent!);
  };

  it('is offered only for a row the person may start', () => {
    const data = awaitingData({ editor: true });
    expect(offered({ ...data, awaiting: data.awaiting!.map((row) => ({ ...row, canEdit: false })) })).toEqual([]);
  });

  it('is offered only for the kinds the person may plan', () => {
    const data = awaitingData({ editor: true });
    const names = offered({ ...data, planning: data.planning.map((p) => ({ ...p, types: p.types.filter((type) => type !== 'events') })) });
    expect(names.some((name) => name.includes('Global Prayer Night'))).toBe(true);
    expect(names.some((name) => name.includes('MNL Crowne'))).toBe(true);
    expect(names.some((name) => name.includes('MNL Team Advance'))).toBe(false);
  });

  it('keeps two Global events of one name, date and time apart', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const data = awaitingData({ editor: true, bare: true });
    const [event] = data.awaiting!;
    const twin = { ...event, id: -9002, awaiting: { ...event.awaiting!, scheduleId: 9002 } };
    expect(offered({ ...data, awaiting: [event, twin] })).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('is offered to nobody whose planning options could not be read, while Global stays', () => {
    render(
      <ServicesScreen
        data={{ ...awaitingData({ editor: true }), planning: [], planningError: 'x' }}
        serviceActions={fixtureServiceActions()}
        templateActions={fixtureTemplateActions}
        now={AWAITING_NOW}
      />,
    );
    expect(screen.queryByRole('button', { name: /^Create runsheet for/ })).not.toBeInTheDocument();
    expect(waiting().length).toBeGreaterThan(0);
  });
});

describe('an event Rock has no time for, or has moved', () => {
  it('shows no time and cannot be started', () => {
    show({ editor: true, odd: true });
    const [row] = titled('MNL Day Away');
    expect(row).toHaveTextContent('Time not set in Rock');
    expect(row).not.toHaveTextContent('12AM');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  const ask = async () => {
    show({ editor: true, odd: true });
    fireEvent.click(screen.getByRole('button', { name: 'Create runsheet for MNL Prayer Night · 7:30PM, Mon 18 Jan' }));
    return screen.findByRole('dialog', { name: 'Was this event moved?' });
  };

  it('names the runsheet that is there and opens it', async () => {
    fireEvent.click(within(await ask()).getByRole('button', { name: 'Open the runsheet of Mon 18 Jan, 7PM' }));
    expect(mockPush).toHaveBeenCalledWith('/services/702');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('still lets a new one be created', async () => {
    fireEvent.click(within(await ask()).getByRole('button', { name: 'Create a new runsheet' }));
    expect(await screen.findByRole('dialog', { name: 'New service' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Was this event moved?' })).not.toBeInTheDocument();
  });
});

describe('the pill of a row', () => {
  it('says the word of its filter button, in the same colour', () => {
    show();
    const buttons = within(screen.getByRole('group', { name: 'Show only' }));
    for (const [title, word] of [['MNL Metrotent · 10AM', 'Metrotent'], ['MNL Prayer Night · 7PM', 'Prayer'], ['MNL Crowne · 9AM', 'Crowne'], ['Global Prayer Night · 6PM', 'Prayer']]) {
      const mark = pill(titled(title)[0])!;
      expect(mark).toHaveTextContent(word);
      const tone = [...mark.classList].find((name) => name.startsWith('v3-tone-'))!;
      expect(buttons.getByRole('button', { name: word })).toHaveClass(tone);
    }
  });

  it('is part of the link to the runsheet, not a control', () => {
    show();
    const row = titled('MNL Metrotent · 10AM')[0];
    expect(pill(row)!.closest('a')).toHaveAttribute('href', '/services/700');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('is left out where no filter word finds the row', () => {
    show({ campus: 'SEL' });
    expect(document.querySelector('.v3-pill')).toBeNull();
  });
});
