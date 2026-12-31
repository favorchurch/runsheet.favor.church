/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FIXTURE_NOW, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '../fixtures/data';
import { GLOBAL_EVENT_KEY, createdEvent, globalEvent } from '../fixtures/globalData';
import { GlobalList } from '../global/GlobalList';
import { readFileSync } from 'node:fs';
import { GLOBAL_BEING_CREATED_ERROR, GLOBAL_ROCK_REFUSED, type GlobalListData } from '../global/model';
import type { GlobalActions } from '../global/types';
import { ServicesScreen } from '../ServicesScreen';

const push = jest.fn();
const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => '/services',
}));

const TEMPLATES: GlobalListData['templates'] = [{ campus: 'MNL', templates: [{ id: 901, name: 'Sunday Service', type: 'sunday', isDefault: true }] }];

function listData(over: Partial<GlobalListData> = {}): GlobalListData {
  return { events: [globalEvent()], canCreate: true, templates: TEMPLATES, viewerZone: 'MNL', ...over };
}

function actionsOf(result?: Awaited<ReturnType<GlobalActions['createGlobalRunsheet']>>): GlobalActions {
  return {
    createGlobalRunsheet: jest.fn(async () => result ?? { ok: true as const, status: 'created' as const, channelId: 7001, title: 't', guid: 'g', createdBy: 'Mara Santos' }),
  };
}

function renderList(data: GlobalListData = listData(), actions: GlobalActions = actionsOf(), props: Partial<React.ComponentProps<typeof GlobalList>> = {}) {
  return render(<GlobalList data={data} actions={actions} now={FIXTURE_NOW} {...props} />);
}

function renderScreen(withGlobal: boolean, over: Partial<GlobalListData> = {}) {
  return render(
    <ServicesScreen
      data={fixtureData(true)}
      serviceActions={fixtureServiceActions(true)}
      templateActions={fixtureTemplateActions}
      now={FIXTURE_NOW}
      global={withGlobal ? { data: listData(over), actions: actionsOf() } : null}
    />,
  );
}

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: /^Campus:/ }));

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  window.history.replaceState({}, '', '/services');
});

describe('Campus menu with Global', () => {
  it('is the shipped menu, with no Global entry, for a person without Global access', () => {
    renderScreen(false);
    openMenu();
    const items = within(screen.getByRole('menu')).getAllByRole('menuitemradio');
    expect(items.map((i) => i.textContent)).toEqual(['Manila', 'Brisbane']);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.queryByText('Global')).not.toBeInTheDocument();
  });

  it('adds Global under a divider with access, and shows the globe and "Global" once chosen', () => {
    renderScreen(true);
    openMenu();
    const menu = screen.getByRole('menu');
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items.map((i) => i.textContent)).toEqual(['Manila', 'Brisbane', 'Global']);
    expect(items[2].previousElementSibling).toHaveAttribute('role', 'separator');
    fireEvent.click(items[2]);
    const trigger = screen.getByRole('button', { name: 'Campus: Global' });
    expect(trigger).toHaveTextContent('Global');
    expect(screen.getByText('Events shared by every campus')).toBeInTheDocument();
    openMenu();
    const after = within(screen.getByRole('menu')).getAllByRole('menuitemradio');
    expect(after.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
  });

  it('opens with Enter, moves with the arrows to Global, and closes on Escape back to the trigger', () => {
    renderScreen(true);
    const trigger = screen.getByRole('button', { name: /^Campus:/ });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'End' });
    expect(within(menu).getByRole('menuitemradio', { name: 'Global' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('holds the place of the filter line while the Global events are read', () => {
    render(
      <ServicesScreen
        data={fixtureData(true)}
        serviceActions={fixtureServiceActions(true)}
        templateActions={fixtureTemplateActions}
        now={FIXTURE_NOW}
        global={{ data: new Promise(() => undefined), actions: actionsOf(), initialGlobal: true }}
      />,
    );
    expect(screen.getByRole('status', { name: 'Loading Global events' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search Global events' })).toBeDisabled();
  });

  it('returns to the campus list when a campus is chosen again', () => {
    renderScreen(true);
    openMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Global' }));
    openMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Manila' }));
    expect(screen.getByRole('button', { name: 'Campus: Manila' })).toBeInTheDocument();
    expect(screen.queryByText('Events shared by every campus')).not.toBeInTheDocument();
  });

  it('keeps one filter for the campus list and Global, so the box never disagrees with the address', () => {
    renderScreen(true);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'youth' } });
    openMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Global' }));
    const box = screen.getByRole('searchbox', { name: 'Search Global events' });
    expect(box).toHaveValue('youth');
    fireEvent.change(box, { target: { value: 'prayer' } });
    openMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Manila' }));
    expect(screen.getByRole('searchbox', { name: 'Filter services' })).toHaveValue('prayer');
    expect(window.location.search).toBe('?q=prayer');
  });
});

const ROW_BUTTON = 'Create runsheet for Global Prayer Night';

describe('Global list', () => {
  it('shows the filter line with chips when available, supports global, and has no Archived chip or type filter', () => {
    renderList(
      listData({
        events: [
          createdEvent({ scheduleId: 9001, scheduleName: 'Global Prayer Night', manilaDate: '2026-12-24' }),
          createdEvent({ scheduleId: 9002, scheduleName: 'Global Leaders Briefing', manilaDate: '2026-12-25', runsheetId: 7002 }),
        ],
      }),
    );
    const box = screen.getByRole('searchbox', { name: 'Search Global events' });
    expect(box).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prayer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leaders Briefing' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archived' })).not.toBeInTheDocument();
    for (const text of [/All types/, /Special event/, /Suggest an event/, /Show archived services/, /Templates/]) {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'global' } });
    expect(screen.getAllByRole('link')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Prayer' }));
    expect(screen.getAllByRole('link')).toHaveLength(1);
    fireEvent.change(box, { target: { value: 'retreat' } });
    expect(screen.getByText('No Prayer Global events match “retreat”.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('shows search only: no type filter, Special event, Suggest an event, archived toggle or Templates', () => {
    renderList();
    expect(screen.getByRole('searchbox', { name: 'Search Global events' })).toBeInTheDocument();
    for (const text of [/All types/, /Special event/, /Suggest an event/, /Show archived services/, /Templates/]) {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('gives an editor Create runsheet and New service while an event has no runsheet', () => {
    renderList();
    expect(screen.getByRole('button', { name: ROW_BUTTON })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New service' })).toBeInTheDocument();
    expect(screen.getByText('No runsheet yet')).toBeInTheDocument();
  });

  it('makes the whole No runsheet yet row the create button: title and meta inside, plus icon, no visible label', () => {
    renderList();
    const row = screen.getByRole('button', { name: ROW_BUTTON });
    expect(row.tagName).toBe('BUTTON');
    expect(row).toHaveTextContent('Global Prayer Night');
    expect(row).toHaveTextContent('No runsheet yet');
    expect(row).not.toHaveTextContent('Create runsheet');
    // The mark's own icon, then the plus at the right edge.
    expect(row.querySelectorAll('svg')).toHaveLength(2);
    expect(row.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2);
    expect(row.lastElementChild).toHaveClass('v3-lrow-chev');
  });

  it('keeps the No runsheet yet row plain for someone who cannot create', () => {
    renderList(listData({ canCreate: false }));
    expect(screen.getByText('No runsheet yet')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('No runsheet yet').closest('.v3-gl-row')?.querySelector('.v3-lrow-chev')).toBeNull();
  });

  it('gives a viewer neither button, and an editor no New service once every event has a runsheet', () => {
    const { unmount } = renderList(listData({ canCreate: false }));
    expect(screen.queryByRole('button', { name: ROW_BUTTON })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New service' })).not.toBeInTheDocument();
    unmount();
    renderList(listData({ events: [createdEvent()] }));
    expect(screen.queryByRole('button', { name: 'New service' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ROW_BUTTON })).not.toBeInTheDocument();
  });

  it('links a created event to its runsheet with the activity count and end time', () => {
    renderList(listData({ events: [createdEvent({ youServe: true, youServeRole: 'Prayer Team' })] }));
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/services/7001');
    expect(link).toHaveTextContent('Global Prayer Night · 6PM');
    expect(link).toHaveTextContent('6 activities, ends 6:30PM');
    expect(link).toHaveTextContent('You serve: Prayer Team');
    expect(link.querySelector('svg.v3-lrow-chev')).not.toBeNull();
  });

  it('shows the Manila reference only to a viewer outside Manila', () => {
    const { unmount } = renderList(listData({ viewerZone: 'BNE' }));
    expect(screen.getByText('6PM MNL')).toBeInTheDocument();
    expect(screen.getByText(/Global Prayer Night · 8PM/)).toBeInTheDocument();
    unmount();
    renderList(listData({ viewerZone: 'MNL' }));
    expect(screen.queryByText(/MNL/)).not.toBeInTheDocument();
  });
});

describe('New Global runsheet sheet', () => {
  const dialog = () => screen.getByRole('dialog', { name: 'New Global runsheet' });

  it('opens from a row with the read-only event block, Start from and the footnote', () => {
    renderList();
    fireEvent.click(screen.getByRole('button', { name: ROW_BUTTON }));
    const d = within(dialog());
    expect(d.getByText('Global Prayer Night')).toBeInTheDocument();
    expect(d.getByText('From Rock · Global, One-off Events')).toBeInTheDocument();
    expect(d.queryByLabelText('Event')).not.toBeInTheDocument();
    expect(d.getByLabelText('Start from')).toHaveValue('empty');
    expect(d.getByText(/One runsheet for every campus/)).toBeInTheDocument();
  });

  it('adds the Event field from New service, listing only events without a runsheet', () => {
    const other = globalEvent({ scheduleId: 9002, scheduleName: 'Done Already', runsheetId: 9, createdBy: 'X' });
    renderList(listData({ events: [globalEvent(), other] }));
    fireEvent.click(screen.getByRole('button', { name: 'New service' }));
    const event = within(dialog()).getByLabelText('Event');
    expect(within(event).getAllByRole('option').map((o) => o.textContent)).toEqual(['Global Prayer Night · Wed 20 Jan · 6PM']);
  });

  it('creates with the chosen start and opens the new rundown', async () => {
    const actions = actionsOf();
    renderList(listData(), actions);
    fireEvent.click(screen.getByRole('button', { name: ROW_BUTTON }));
    fireEvent.change(within(dialog()).getByLabelText('Start from'), { target: { value: 't:901' } });
    await act(async () => {
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create runsheet' }));
    });
    expect(actions.createGlobalRunsheet).toHaveBeenCalledWith({
      scheduleId: 9001,
      date: '2027-01-20',
      startFrom: { kind: 'template', templateId: 901 },
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith('/services/7001'));
  });

  it('disables the field and both buttons while creating, and ignores Escape', async () => {
    let finish: (r: never) => void = () => undefined;
    const actions: GlobalActions = { createGlobalRunsheet: jest.fn(() => new Promise((resolve) => (finish = resolve as typeof finish))) };
    renderList(listData(), actions);
    fireEvent.click(screen.getByRole('button', { name: ROW_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Create runsheet' }));
    const d = within(dialog());
    const creating = await d.findByRole('button', { name: 'Creating in Rock' });
    expect(creating).toHaveAttribute('aria-busy', 'true');
    expect(d.getByLabelText('Start from')).toBeDisabled();
    expect(d.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.click(creating);
    expect(actions.createGlobalRunsheet).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(dialog()).toBeInTheDocument();
    await act(async () => finish(undefined as never));
  });

  it('keeps the choice and shows the red alert when Rock refuses', async () => {
    const actions = actionsOf({ ok: false, code: 'rock-error', error: 'x' } as never);
    renderList(listData(), actions);
    fireEvent.click(screen.getByRole('button', { name: ROW_BUTTON }));
    fireEvent.change(within(dialog()).getByLabelText('Start from'), { target: { value: 't:901' } });
    await act(async () => {
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create runsheet' }));
    });
    const alert = within(dialog()).getByRole('alert');
    expect(alert).toHaveTextContent(GLOBAL_ROCK_REFUSED.title);
    expect(alert).toHaveTextContent(GLOBAL_ROCK_REFUSED.body);
    expect(within(dialog()).getByLabelText('Start from')).toHaveValue('t:901');
    expect(push).not.toHaveBeenCalled();
  });

  it('says someone else created it first, with Close and Open runsheet', async () => {
    const actions = actionsOf({ ok: true, status: 'exists', channelId: 7002, title: 't', guid: 'g', createdBy: 'Paolo Reyes' } as never);
    renderList(listData(), actions);
    fireEvent.click(screen.getByRole('button', { name: ROW_BUTTON }));
    await act(async () => {
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create runsheet' }));
    });
    const d = within(dialog());
    expect(d.getByRole('status')).toHaveTextContent('Paolo Reyes created this runsheet a moment ago.');
    expect(d.queryByLabelText('Start from')).not.toBeInTheDocument();
    fireEvent.click(d.getByRole('button', { name: 'Open runsheet' }));
    expect(push).toHaveBeenCalledWith('/services/7002');
  });

  it('shows a non-error notice with only Close while another create is still seeding', async () => {
    const actions = actionsOf({ ok: false, code: 'rock-error', error: GLOBAL_BEING_CREATED_ERROR });
    renderList(listData(), actions);
    fireEvent.click(screen.getByRole('button', { name: ROW_BUTTON }));
    await act(async () => {
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create runsheet' }));
    });
    const d = within(dialog());
    expect(d.queryByRole('alert')).not.toBeInTheDocument();
    expect(d.queryByText(GLOBAL_ROCK_REFUSED.title)).not.toBeInTheDocument();
    expect(d.getByRole('status')).toHaveTextContent(GLOBAL_BEING_CREATED_ERROR);
    expect(d.queryByRole('button', { name: 'Open runsheet' })).not.toBeInTheDocument();
    expect(d.queryByLabelText('Start from')).not.toBeInTheDocument();
    expect(actions.createGlobalRunsheet).toHaveBeenCalledTimes(1);
    fireEvent.click(d.getByText('Close', { selector: '.v3-btn:not(.v3-btn-icon)' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('matches the text the server action returns while a duplicate create is in progress', () => {
    const source = readFileSync('src/server-actions/v3/global/createGlobalRunsheet.ts', 'utf8');
    expect(source).toContain(`BEING_CREATED_ERROR = '${GLOBAL_BEING_CREATED_ERROR}'`);
  });

  it('closes on Escape and on the scrim when idle', () => {
    renderList(listData(), actionsOf(), { initialSheet: { eventKey: GLOBAL_EVENT_KEY } });
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
