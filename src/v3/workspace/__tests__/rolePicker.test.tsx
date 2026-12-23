/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ROLE_UNCONFIRMED, type KeyRolePerson } from '@/lib/v3/keyRoles';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { KeyRolesSection } from '../KeyRoles';
import { RolePicker } from '../RolePicker';
import { connectKeyRoleSource } from '../rolePicker/connected';
import { KeyRoleSourceContext, TYPED_ROLE_REFUSAL, type KeyRoleSource } from '../rolePicker/source';
import { ConnectedWorkspace } from '../ConnectedWorkspace';
import { fixturePlan } from '../fixtures/data';

const mockGetTeam = jest.fn();
const mockChange = jest.fn();
const mockDetails = jest.fn();
const mockSaveField = jest.fn();
const mockBulkSave = jest.fn();
const mockSearch = jest.fn();
const mockRosterWrite = jest.fn();
jest.mock('@/server-actions/v3/keyRoles/getKeyRoleTeam', () => ({ getKeyRoleTeam: (...a: unknown[]) => mockGetTeam(...a) }));
jest.mock('@/server-actions/v3/keyRoles/changeKeyRole', () => ({ changeKeyRole: (...a: unknown[]) => mockChange(...a) }));
// Under the real changeKeyRole, for the tests that run it.
jest.mock('@/server-actions/rockSyncRosterRole', () => ({ rockSyncRosterRole: (...a: unknown[]) => mockRosterWrite(...a) }));
jest.mock('@/server-actions/v3/keyRoles/schemas', () => ({ KeyRoleChangeInputSchema: { safeParse: (data: unknown) => ({ success: true, data }) } }));
jest.mock('@/server-actions/v3/keyRoles/roleRock', () => ({
  failed: (reason: string, error: string) => ({ status: 'failed', reason, error }),
  gateKeyRoleEditor: async () => ({ ok: true, channelName: 'MNL Crowne // December 27, 2099 // 3PM' }),
  rosterableRole: (_channel: string, roleTitle: string) => ({ roleTitle }),
  resolveRoleLinkage: async () => ({}),
  readRolePeople: async () => [{ personId: 1, name: 'Ana Lopez' }],
  readTeamMembers: async () => [1, 2, 3].map((personId) => ({ personId, name: `P${personId}` })),
}));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: (...a: unknown[]) => mockDetails(...a) }));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: (...a: unknown[]) => mockSaveField(...a) }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: (...a: unknown[]) => mockBulkSave(...a) }));
jest.mock('@/server-actions/searchRockPeople', () => ({ searchRockPeople: (...a: unknown[]) => mockSearch(...a) }));
// The real route, without the parts that need a server.
const mockRouter = { refresh: jest.fn(), push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter, usePathname: () => '/services/2291' }));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
const mockQuiet = { toast: null, others: [], changes: undefined, editing: {} };
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => mockQuiet }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));

const ANA = { personId: 1, name: 'Ana Lopez' };
const PAOLO = { personId: 2, name: 'Paolo Reyes' };
const TESS = { personId: 3, name: 'Tess Navarro-Villaseñor' };
const TEAM = [ANA, PAOLO, TESS];
const TEAM_URL = 'https://rock.example.org/GroupScheduler/19095';
const LINKED: PlanKeyRole = { role: 'Worship Leaders', state: 'linked', value: 'Ana Lopez', rosterUrl: TEAM_URL };
const TYPED: PlanKeyRole = { role: 'Worship Leaders', state: 'not-linked', value: 'Dan Whitaker' };

type SourceCall = Exclude<keyof KeyRoleSource, 'photoSrc'>;
type SourceMocks = { [K in SourceCall]: jest.Mock<ReturnType<KeyRoleSource[K]>, Parameters<KeyRoleSource[K]>> };

/** Rock with Ana on the role, applying each change; the runsheet with Dan typed on it. */
function rock(over: Partial<KeyRoleSource> = {}): SourceMocks {
  let on: KeyRolePerson[] = [ANA];
  let names = ['Dan Whitaker'];
  return {
    readTeam: jest.fn<ReturnType<KeyRoleSource['readTeam']>, [string]>(async (role) => ({ status: 'ok', roleTitle: role, onRole: on, members: TEAM })),
    change: jest.fn<ReturnType<KeyRoleSource['change']>, Parameters<KeyRoleSource['change']>>(async (_role, op, person) => {
      on = op === 'add' ? [...on, person] : on.filter((p) => p.personId !== person.personId);
      return { status: 'saved', people: on };
    }),
    searchPeople: jest.fn(async () => ['Dana Cole']),
    saveTyped: jest.fn<ReturnType<KeyRoleSource['saveTyped']>, Parameters<KeyRoleSource['saveTyped']>>(async (_role, op, name) => {
      names = op === 'add' ? [...names, name] : names.filter((n) => n !== name);
      return { status: 'saved', names };
    }),
    ...over,
  } as SourceMocks;
}

function setup(source: KeyRoleSource, role: PlanKeyRole = LINKED) {
  const onChange = jest.fn();
  render(
    <KeyRoleSourceContext.Provider value={source}>
      <div className="v3">
        <RolePicker role={role} variant="cell" onChange={onChange} />
        <button type="button">Elsewhere</button>
      </div>
    </KeyRoleSourceContext.Provider>,
  );
  return { onChange, cell: screen.getByRole('button', { name: /^Worship Leaders: / }) };
}

async function openPicker(source: KeyRoleSource, role?: PlanKeyRole) {
  const view = setup(source, role);
  await act(async () => fireEvent.click(view.cell));
  const dialog = screen.getByRole('dialog', { name: 'Worship Leaders' });
  return { ...view, dialog, field: within(dialog).getByRole('textbox') };
}
/** A closing picker steps back over its history entry a moment later; jsdom drops that step if a new entry comes first. */
const settle = () => waitFor(() => expect(window.history.state?.[OVERLAY_KEY]).toBeUndefined(), { timeout: 10_000 });
/** A whole mouse press: the picker closes on a press outside it, so one inside must not count. */
const press = (el: HTMLElement) =>
  act(async () => {
    fireEvent.mouseDown(el);
    fireEvent.mouseUp(el);
    fireEvent.click(el);
  });
const type = (field: HTMLElement, value: string) => act(async () => void fireEvent.change(field, { target: { value } }));
const enter = (field: HTMLElement) => act(async () => void fireEvent.keyDown(field, { key: 'Enter' }));

const width = (px: number) => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 600px') && px >= 600,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
};
const realMatchMedia = window.matchMedia;

beforeEach(() => {
  jest.clearAllMocks();
  width(1440);
});
// A picker still open steps back over its history entry as it unmounts: that ends before the next test.
afterEach(async () => {
  cleanup();
  await settle();
});
afterAll(() => {
  window.matchMedia = realMatchMedia;
});

describe('role picker placement', () => {
  /** jsdom has no layout: a 360px picker, and a 44px cell with its top at `top` in a 900px window. */
  const layout = (top: number) => {
    const spies = [
      jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(358),
      jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(360),
      jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(358),
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 44, left: 100, right: 190, width: 90, height: 44 } as DOMRect),
    ];
    const height = window.innerHeight;
    window.innerHeight = 900;
    return () => {
      spies.forEach((spy) => spy.mockRestore());
      window.innerHeight = height;
    };
  };
  it.each([
    ['4px under the cell when there is room', 200, '248px'],
    ['2px above the cell when there is no room under it, as stamped', 649, '287px'],
  ])('opens %s', async (_where, cellTop, top) => {
    const restore = layout(cellTop);
    try {
      const { dialog } = await openPicker(rock());
      expect(dialog.style.top).toBe(top);
    } finally {
      restore();
    }
  });

  it('keeps the phone sheet above the on-screen keyboard', async () => {
    width(390);
    const view = Object.assign(new EventTarget(), { width: 390, height: 500, offsetTop: 0, offsetLeft: 0 });
    const real = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: view });
    try {
      const { dialog } = await openPicker(rock());
      expect(dialog.style.bottom).toBe(`${window.innerHeight - 500}px`);
      view.height = 300;
      act(() => void view.dispatchEvent(new Event('resize')));
      expect(dialog.style.bottom).toBe(`${window.innerHeight - 300}px`);
      expect(parseFloat(dialog.style.maxHeight)).toBeLessThan(300);
      cleanup();
    } finally {
      if (real) Object.defineProperty(window, 'visualViewport', real);
      else delete (window as { visualViewport?: unknown }).visualViewport;
    }
  });
});

describe('role picker on a Rock-linked role', () => {
  it('opens on the field with the people on the role, the rest of the team and the Rock link', async () => {
    const { dialog, field, cell } = await openPicker(rock());
    expect(cell).toHaveAttribute('aria-expanded', 'true');
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('placeholder', 'Add person');
    expect(within(dialog).getByRole('button', { name: 'Remove Ana Lopez from Worship Leaders' })).toBeInTheDocument();
    const team = within(dialog).getByRole('list', { name: 'Worship Leaders team' });
    expect(within(team).getAllByRole('button').map((b) => b.textContent)).toEqual(['Paolo Reyes', 'Tess Navarro-Villaseñor']);
    expect(dialog).toHaveTextContent('Each change saves to the Rock roster.');
    expect(within(dialog).getByRole('link', { name: /^Rock/ })).toHaveAttribute('href', TEAM_URL);
    // No title and nothing to confirm or close with.
    expect(within(dialog).queryByText('Worship Leaders')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /done|save|cancel|close/i })).not.toBeInTheDocument();
  });

  it('filters while typing, ignoring accents, and Enter adds the top match and stays open', async () => {
    const source = rock();
    const { dialog, field, onChange } = await openPicker(source);
    await type(field, 'villasenor');
    await enter(field);
    expect(source.change).toHaveBeenCalledTimes(1);
    expect(source.change).toHaveBeenCalledWith('Worship Leaders', 'add', TESS);
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Ana Lopez, Tess Navarro-Villaseñor', [ANA, TESS]);
    expect(within(dialog).getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    // A second Enter on the empty field adds nobody.
    await enter(field);
    expect(source.change).toHaveBeenCalledTimes(1);
  });

  it('puts a name typed in full above a longer name that contains it', async () => {
    const members = [{ personId: 4, name: 'Anna Rose Tan' }, { personId: 5, name: 'Rose Tan' }];
    const source = rock({ readTeam: jest.fn(async (role: string) => ({ status: 'ok' as const, roleTitle: role, onRole: [], members })) });
    const { field } = await openPicker(source);
    await type(field, 'rose tan');
    await enter(field);
    expect(source.change).toHaveBeenCalledWith('Worship Leaders', 'add', members[1]);
  });

  it('keeps Tab inside the picker at both ends', async () => {
    const { dialog } = await openPicker(rock());
    const first = within(dialog).getByRole('button', { name: /^Remove Ana Lopez/ });
    const last = within(dialog).getByRole('link', { name: /Rock/ });
    act(() => last.focus());
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('says saving, then saved and announces it, and Undo takes the change back', async () => {
    let finish = () => undefined as void;
    const source = rock();
    const apply = source.change.getMockImplementation()!;
    source.change.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return apply(...args);
    });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(dialog).toHaveTextContent('Saving to the Rock roster');
    expect(onChange).not.toHaveBeenCalled();
    // One change at a time.
    await press(within(dialog).getByRole('button', { name: 'Tess Navarro-Villaseñor' }));
    expect(source.change).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    expect(dialog).toHaveTextContent('Saved to the Rock roster.');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Paolo Reyes added to Worship Leaders. Saved.');

    await press(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(source.change).toHaveBeenLastCalledWith('Worship Leaders', 'remove', expect.objectContaining(PAOLO));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', 'Ana Lopez', [ANA]);
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toHaveTextContent('Change undone.');
  });

  it('puts a removed person back with Undo', async () => {
    const source = rock();
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: /^Remove Ana Lopez/ }));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', '', []);
    await press(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(source.change).toHaveBeenLastCalledWith('Worship Leaders', 'add', expect.objectContaining(ANA));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', 'Ana Lopez', [ANA]);
  });

  it('offers no Undo for removing someone Rock would refuse to put back', async () => {
    const source = rock({ readTeam: jest.fn(async (role: string) => ({ status: 'ok' as const, roleTitle: role, onRole: [ANA], members: [PAOLO] })) });
    const { dialog } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: /^Remove Ana Lopez/ }));
    expect(dialog).toHaveTextContent('Saved to the Rock roster.');
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('offers a second person with the same name as someone on the role', async () => {
    const other = { personId: 9, name: 'Ana Lopez' };
    const source = rock({ readTeam: jest.fn(async (role: string) => ({ status: 'ok' as const, roleTitle: role, onRole: [ANA], members: [ANA, other] })) });
    const { dialog } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Ana Lopez' }));
    expect(source.change).toHaveBeenCalledWith('Worship Leaders', 'add', other);
  });

  it('does not add anyone on the Enter that ends an input method composition', async () => {
    const source = rock();
    const { field } = await openPicker(source);
    await type(field, 'paolo');
    await act(async () => void fireEvent.keyDown(field, { key: 'Enter', isComposing: true }));
    expect(source.change).not.toHaveBeenCalled();
    await enter(field);
    expect(source.change).toHaveBeenCalledTimes(1);
  });

  it('keeps the value and says so when Rock refuses', async () => {
    const source = rock({ change: jest.fn(async () => ({ status: 'failed' as const, reason: 'rock-error' as const, error: 'Rock did not save this. Nothing changed.' })) });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    const caption = within(dialog).getAllByText('Rock did not save this. Nothing changed.').find((el) => el.tagName === 'P');
    expect(caption).toHaveClass('v3-rp-cap-bad');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Rock did not save this. Nothing changed.');
    expect(onChange).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('asks Rock what happened when the answer to a change is lost', async () => {
    const source = rock();
    const apply = source.change.getMockImplementation()!;
    source.change.mockImplementationOnce(async (...args) => {
      await apply(...args);
      throw new Error('network');
    });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Ana Lopez, Paolo Reyes', [ANA, PAOLO]);
    // Rock shows Paolo on the role, not who put them there.
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();

    source.change.mockRejectedValueOnce(new Error('network'));
    await press(within(dialog).getByRole('button', { name: 'Tess Navarro-Villaseñor' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    // Rock does not show it yet, but the server may still be writing it.
    expect(dialog).toHaveTextContent(ROLE_UNCONFIRMED);
    expect(dialog).not.toHaveTextContent('Nothing changed');

    // A removal that reached Rock is a removal, not a refusal.
    source.change.mockImplementationOnce(async (...args) => {
      await apply(...args);
      throw new Error('network');
    });
    await press(within(dialog).getByRole('button', { name: /^Remove Ana Lopez/ }));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', 'Paolo Reyes', [PAOLO]);
  });

  it('does not claim nothing changed when Rock cannot say what happened', async () => {
    const source = rock();
    const { dialog, onChange } = await openPicker(source);
    source.change.mockRejectedValueOnce(new Error('network'));
    source.readTeam.mockRejectedValueOnce(new Error('network'));
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(dialog).toHaveTextContent(ROLE_UNCONFIRMED);
    expect(dialog).not.toHaveTextContent('Nothing changed');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says a change is unconfirmed, with no Undo, when the server could not settle it with Rock', async () => {
    const { changeKeyRole } = jest.requireActual<typeof import('@/server-actions/v3/keyRoles/changeKeyRole')>('@/server-actions/v3/keyRoles/changeKeyRole');
    const source = rock();
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toBeInTheDocument();

    mockRosterWrite.mockResolvedValueOnce({ success: false, people: [], error: ROLE_UNCONFIRMED, unconfirmed: true });
    source.change.mockImplementationOnce((_role, op, person) =>
      changeKeyRole({ channelId: 2291, roleTitle: 'Roster: Worship Leader', op, personId: person.personId }),
    );
    await press(within(dialog).getByRole('button', { name: 'Tess Navarro-Villaseñor' }));
    expect(mockRosterWrite).toHaveBeenCalledTimes(1);
    const caption = within(dialog).getAllByText(ROLE_UNCONFIRMED).find((el) => el.tagName === 'P');
    expect(caption).toHaveClass('v3-rp-cap-bad');
    expect(within(dialog).getByRole('status')).toHaveTextContent(ROLE_UNCONFIRMED);
    expect(dialog).not.toHaveTextContent('Nothing changed');
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('keeps a change saved while the picker was closed and opened again', async () => {
    let finish = () => undefined as void;
    let answer = () => undefined as void;
    const source = rock();
    const apply = source.change.getMockImplementation()!;
    source.change.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return apply(...args);
    });
    const { cell, dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    await press(cell);
    await settle();
    // The second read left before the change landed, and answers after it with the old people.
    source.readTeam.mockImplementationOnce(async (role) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { status: 'ok', roleTitle: role, onRole: [ANA], members: TEAM };
    });
    await press(cell);
    await act(async () => finish());
    await act(async () => answer());
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Ana Lopez, Paolo Reyes', [ANA, PAOLO]);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^Remove Paolo Reyes/ })).toBeInTheDocument();
  });

  it.each([
    ['add', 'Paolo Reyes', [ANA, PAOLO], 'Ana Lopez, Paolo Reyes', 'Paolo Reyes is on Worship Leaders.'],
    ['remove', /^Remove Ana Lopez/, [], '', 'Ana Lopez is not on Worship Leaders.'],
  ] as const)('offers no Undo for an %s another editor already made', async (op, name, now, value, said) => {
    const source = rock();
    source.change.mockResolvedValueOnce({ status: 'saved', people: [...now], unchanged: true });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name }));
    expect(source.change).toHaveBeenCalledWith('Worship Leaders', op, expect.anything());
    // The other editor's change shows, and stays theirs.
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', value, TEAM.filter((p) => value.split(', ').includes(p.name)));
    expect(within(dialog).getByRole('status')).toHaveTextContent(said);
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('forgets an earlier change once one turns out to be another editor\'s', async () => {
    const source = rock();
    const { dialog } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(within(dialog).getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    source.change.mockResolvedValueOnce({ status: 'saved', people: TEAM, unchanged: true });
    await press(within(dialog).getByRole('button', { name: 'Tess Navarro-Villaseñor' }));
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('saves nothing and says so when the route gives no source', async () => {
    render(
      <div className="v3">
        <RolePicker role={LINKED} variant="inline" onChange={jest.fn()} />
      </div>,
    );
    await press(screen.getByRole('button', { name: /^Worship Leaders: / }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not read this team from Rock.');
  });

  it('waits for the team before anyone can be removed, and shows a read that failed', async () => {
    let answer: (team: Awaited<ReturnType<KeyRoleSource['readTeam']>>) => void = () => undefined;
    const source = rock({ readTeam: jest.fn(() => new Promise<Awaited<ReturnType<KeyRoleSource['readTeam']>>>((resolve) => (answer = resolve))) });
    const { dialog } = await openPicker(source);
    expect(dialog).toHaveTextContent('Reading the team from Rock');
    await press(within(dialog).getByRole('button', { name: /^Remove Ana Lopez/ }));
    expect(source.change).not.toHaveBeenCalled();
    expect(source.saveTyped).not.toHaveBeenCalled();
    await act(async () => answer({ status: 'failed', reason: 'rock-error', error: 'Could not read this team from Rock.' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not read this team from Rock.');
    expect(dialog).not.toHaveTextContent('Everyone on this team is already on.');
  });

  it('says when no one matches and when everyone is on', async () => {
    const source = rock({ readTeam: jest.fn(async (role) => ({ status: 'ok' as const, roleTitle: role, onRole: [ANA], members: [ANA] })) });
    const { dialog, field } = await openPicker(source);
    expect(dialog).toHaveTextContent('Everyone on this team is already on.');
    await type(field, 'zed');
    expect(dialog).toHaveTextContent('No one on this team matches “zed”.');
    await enter(field);
    expect(source.change).not.toHaveBeenCalled();
  });
});

describe('closing the role picker', () => {
  const closed = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  it('closes on Back, staying on the page, with focus on the cell', async () => {
    const { cell } = await openPicker(rock());
    const here = window.location.href;
    act(() => window.history.back());
    await waitFor(closed);
    expect(window.location.href).toBe(here);
    expect(cell).toHaveFocus();
  });

  it('closes on Escape and on its cell, with focus on the cell', async () => {
    const { cell, field } = await openPicker(rock());
    const under = jest.fn();
    document.addEventListener('keydown', under);
    fireEvent.keyDown(field, { key: 'Escape' });
    document.removeEventListener('keydown', under);
    closed();
    expect(under).not.toHaveBeenCalled();
    expect(cell).toHaveFocus();
    await settle();

    await press(cell);
    await press(cell);
    closed();
    expect(cell).toHaveFocus();
  });

  it('closes on an outside press and leaves focus where the press put it', async () => {
    const { cell } = await openPicker(rock());
    fireEvent.mouseDown(document.body);
    closed();
    await waitFor(() => expect(cell).toHaveFocus());
    await settle();

    await press(cell);
    const other = screen.getByRole('button', { name: 'Elsewhere' });
    fireEvent.mouseDown(other);
    other.focus();
    await settle();
    closed();
    expect(other).toHaveFocus();
  });

  it('is a titled sheet with a scrim that closes it under 600px', async () => {
    width(390);
    const { cell, dialog } = await openPicker(rock());
    expect(dialog).toHaveClass('v3-sheet');
    expect(within(dialog).getByText('Worship Leaders')).toBeInTheDocument();
    expect(parseFloat(dialog.style.maxHeight)).toBeLessThan(window.innerHeight * 0.6);
    await press(document.querySelector<HTMLElement>('.v3-scrim')!);
    closed();
    expect(cell).toHaveFocus();
  });
});

describe('role picker on a role Rock does not roster', () => {
  it('suggests names from two letters and saves a typed name on the runsheet only', async () => {
    const source = rock();
    const { dialog, field, onChange } = await openPicker(source, TYPED);
    expect(source.readTeam).not.toHaveBeenCalled();
    expect(field).toHaveAttribute('placeholder', 'Type a name');
    expect(dialog).toHaveTextContent('Saved on the runsheet only.');
    await type(field, 'D');
    expect(within(dialog).queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(source.searchPeople).not.toHaveBeenCalled();
    await type(field, 'Dana');
    expect(within(dialog).getByRole('button', { name: 'Add “Dana”' })).toBeInTheDocument();
    expect(await within(dialog).findByRole('button', { name: 'Dana Cole' })).toBeInTheDocument();
    await press(within(dialog).getByRole('button', { name: 'Add “Dana”' }));
    expect(source.saveTyped).toHaveBeenCalledWith('Worship Leaders', 'add', 'Dana');
    expect(source.change).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Dan Whitaker, Dana');
    await press(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(source.saveTyped).toHaveBeenLastCalledWith('Worship Leaders', 'remove', 'Dana');
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', 'Dan Whitaker');
  });

  it.each([
    ['add', ['Dan Whitaker', 'Dana'], 'Dan Whitaker, Dana', 'Dana is on Worship Leaders.'],
    ['remove', [], '', 'Dan Whitaker is not on Worship Leaders.'],
  ] as const)('offers no Undo for a typed %s another editor already made', async (op, names, value, said) => {
    const source = rock();
    source.saveTyped.mockResolvedValueOnce({ status: 'saved', names: [...names], unchanged: true });
    const { dialog, field, onChange } = await openPicker(source, TYPED);
    if (op === 'add') {
      await type(field, 'Dana');
      await enter(field);
    } else await press(within(dialog).getByRole('button', { name: /^Remove Dan Whitaker/ }));
    expect(source.saveTyped).toHaveBeenCalledWith('Worship Leaders', op, op === 'add' ? 'Dana' : 'Dan Whitaker');
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', value);
    expect(within(dialog).getByRole('status')).toHaveTextContent(said);
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('drops the suggestions for an earlier search, so Enter adds the name in the field', async () => {
    const source = rock();
    const { dialog, field } = await openPicker(source, TYPED);
    await type(field, 'Dana');
    await within(dialog).findByRole('button', { name: 'Dana Cole' });
    await type(field, 'Zed');
    expect(within(dialog).queryByRole('button', { name: 'Dana Cole' })).not.toBeInTheDocument();
    await enter(field);
    expect(source.saveTyped).toHaveBeenCalledWith('Worship Leaders', 'add', 'Zed');
  });

  it('shows the names the plan holds when it is opened again', async () => {
    const source = rock();
    const picker = (role: PlanKeyRole) => (
      <KeyRoleSourceContext.Provider value={source}>
        <RolePicker role={role} variant="cell" onChange={jest.fn()} />
      </KeyRoleSourceContext.Provider>
    );
    const { rerender } = render(picker(TYPED));
    const cell = screen.getByRole('button', { name: /^Worship Leaders: / });
    await press(cell);
    await type(screen.getByRole('textbox'), 'Dana');
    await enter(screen.getByRole('textbox'));
    await press(cell);
    await settle();
    rerender(picker({ ...TYPED, value: 'Eli Tan' }));
    await press(cell);
    expect(within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Remove Eli Tan from Worship Leaders',
    ]);
  });

  it('stores a name with a comma as one person, so Undo finds it', async () => {
    const source = rock({ searchPeople: jest.fn(async () => ['Juan Cruz, Jr.']) });
    const { dialog, field, onChange } = await openPicker(source, TYPED);
    await type(field, 'Juan');
    await press(await within(dialog).findByRole('button', { name: 'Juan Cruz, Jr.' }));
    expect(source.saveTyped).toHaveBeenLastCalledWith('Worship Leaders', 'add', 'Juan Cruz Jr.');
    // Already on, so not suggested again.
    await type(field, 'Juan');
    expect(within(dialog).queryByRole('button', { name: 'Juan Cruz, Jr.' })).not.toBeInTheDocument();
    await press(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', 'Dan Whitaker');
  });

  it('keeps the value when the runsheet refuses or its answer is lost', async () => {
    const source = rock();
    const { dialog, field, onChange } = await openPicker(source, TYPED);
    source.saveTyped.mockResolvedValueOnce({ status: 'failed', error: TYPED_ROLE_REFUSAL });
    await type(field, 'Dana');
    await enter(field);
    expect(dialog).toHaveTextContent(TYPED_ROLE_REFUSAL);
    source.saveTyped.mockRejectedValueOnce(new Error('network'));
    await type(field, 'Dana');
    await enter(field);
    expect(dialog).toHaveTextContent(ROLE_UNCONFIRMED);
    expect(onChange).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
  });

  it('saves on the runsheet when Rock answers a change with "not linked"', async () => {
    const source = rock();
    source.change.mockResolvedValueOnce({ status: 'unlinked' });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(source.saveTyped).toHaveBeenCalledWith('Worship Leaders', 'add', 'Paolo Reyes');
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Dan Whitaker, Paolo Reyes');
    expect(dialog).toHaveTextContent('Saved on the runsheet only.');
  });

  it('turns to typed names when Rock answers that the role is not linked', async () => {
    const source = rock({ readTeam: jest.fn(async () => ({ status: 'unlinked' as const })) });
    const { field } = await openPicker(source);
    expect(field).toHaveAttribute('placeholder', 'Type a name');
  });
});

describe('who gets a picker', () => {
  const roles = (over: Partial<Parameters<typeof KeyRolesSection>[0]>) =>
    render(<KeyRolesSection roles={[LINKED]} canEdit offline={false} onChangeRole={jest.fn()} {...over} />);

  it('is an editor, online, with a roster that can be read', () => {
    roles({});
    expect(screen.getByRole('button', { name: 'Worship Leaders: Ana Lopez. Change' })).toBeInTheDocument();
  });

  it.each([
    ['a viewer, or a running service with Edit off', { canEdit: false }],
    ['offline', { offline: true }],
    ['an unreadable roster', { roles: [{ ...LINKED, state: 'unavailable' as const }] }],
  ])('is plain text for %s', (_who, over) => {
    roles(over);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Ana Lopez')).toBeInTheDocument();
  });
});

describe('the connected source', () => {
  let source: KeyRoleSource;
  beforeEach(() => {
    source = connectKeyRoleSource(2291);
  });
  const COLUMNS = [
    // Restricted, so the plan never reads a role from it.
    { id: 5, key: 'PREACHERNOTES', name: 'Preacher Notes', fieldTypeId: 18 },
    { id: 6, key: 'LIGHTING', name: 'Lighting', fieldTypeId: 1 },
    { id: 7, key: 'PLATFORM', name: 'Platform', fieldTypeId: 18 },
  ];
  const sheet = (items: unknown[]) => mockDetails.mockResolvedValue({ success: true, data: { columns: COLUMNS, items } });
  const SAVED = { status: 'saved', history: { recorded: true, revision: 1 } };
  const lead = (value: string) => ({ id: 55, title: 'Roster: Security Lead', attributeValues: { PLATFORM: value } });

  it('reads and changes a role by its runsheet title', async () => {
    await source.readTeam('Security Lead');
    expect(mockGetTeam).toHaveBeenCalledWith({ channelId: 2291, roleTitle: 'Roster: Security Lead' });
    await source.change('Security Lead', 'remove', PAOLO);
    expect(mockChange).toHaveBeenCalledWith({ channelId: 2291, roleTitle: 'Roster: Security Lead', op: 'remove', personId: 2 });
  });

  it('adds a typed name to what the runsheet holds now', async () => {
    sheet([{ id: 55, title: 'Roster: Security Lead', attributeValues: { PLATFORM: 'Bea Cruz' } }]);
    mockSaveField.mockResolvedValue(SAVED);
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual({ status: 'saved', names: ['Bea Cruz', 'Dana Cole'] });
    expect(mockSaveField).toHaveBeenCalledWith({ channelId: 2291, itemId: 55, field: 'PLATFORM', baseValue: 'Bea Cruz', value: 'Bea Cruz, Dana Cole' });
    expect(mockBulkSave).not.toHaveBeenCalled();
  });

  it('removes a typed name, and writes nothing when there is no row to remove it from', async () => {
    mockSaveField.mockResolvedValue(SAVED);
    sheet([lead('Bea Cruz, Dana Cole')]);
    await expect(source.saveTyped('Security Lead', 'remove', 'Bea Cruz')).resolves.toEqual({ status: 'saved', names: ['Dana Cole'] });
    expect(mockSaveField).toHaveBeenLastCalledWith(expect.objectContaining({ field: 'PLATFORM', value: 'Dana Cole' }));
    mockSaveField.mockClear();
    sheet([]);
    await expect(source.saveTyped('Security Lead', 'remove', 'Bea Cruz')).resolves.toEqual({ status: 'saved', names: [], unchanged: true });
    expect(mockSaveField).not.toHaveBeenCalled();
    expect(mockBulkSave).not.toHaveBeenCalled();
  });

  it('says so when another editor already typed the name', async () => {
    sheet([lead('Bea Cruz, Dana Cole')]);
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual({ status: 'saved', names: ['Bea Cruz', 'Dana Cole'], unchanged: true });
    expect(mockSaveField).not.toHaveBeenCalled();
  });

  it('keeps the name just added when Rock still reads back the old value', async () => {
    mockSaveField.mockResolvedValue(SAVED);
    sheet([lead('Bea Cruz')]);
    await source.saveTyped('Security Lead', 'add', 'Dana Cole');
    await expect(source.saveTyped('Security Lead', 'add', 'Eli Tan')).resolves.toEqual({ status: 'saved', names: ['Bea Cruz', 'Dana Cole', 'Eli Tan'] });
    expect(mockSaveField).toHaveBeenLastCalledWith(expect.objectContaining({ baseValue: 'Bea Cruz, Dana Cole', value: 'Bea Cruz, Dana Cole, Eli Tan' }));
  });

  /** Rock's stored value, as saveField checks it: a save on another base is a conflict. */
  const stored = (value: string) => {
    const cell = { value };
    mockSaveField.mockImplementation(async ({ baseValue, value: next }: { baseValue: string; value: string }) => {
      if (baseValue !== cell.value) {
        return cell.value === next ? { status: 'saved', history: { recorded: false, reason: 'unchanged' } } : { status: 'conflict' };
      }
      cell.value = next;
      return SAVED;
    });
    return cell;
  };

  it.each([
    ['add', 'Bea Cruz', 'Bea Cruz, Dana Cole'],
    ['remove', 'Bea Cruz, Dana Cole', 'Bea Cruz'],
  ] as const)('makes an %s again after another editor took it back', async (op, before, after) => {
    const cell = stored(before);
    sheet([lead(before)]);
    await source.saveTyped('Security Lead', op, 'Dana Cole');
    expect(cell.value).toBe(after);
    cell.value = before;
    await expect(source.saveTyped('Security Lead', op, 'Dana Cole')).resolves.toEqual({ status: 'saved', names: after.split(', ') });
    expect(cell.value).toBe(after);
  });

  it.each([
    ['add', 'Bea Cruz', 'Bea Cruz, Dana Cole'],
    ['remove', 'Bea Cruz, Dana Cole', 'Bea Cruz'],
  ] as const)('says an %s was already made when the other editor got there after the read', async (op, before, after) => {
    const cell = stored(after);
    sheet([lead(before)]);
    await expect(source.saveTyped('Security Lead', op, 'Dana Cole')).resolves.toEqual({ status: 'saved', names: after.split(', '), unchanged: true });
    expect(cell.value).toBe(after);
  });

  it('saves another name after another editor took the last one back', async () => {
    const cell = stored('Bea Cruz');
    sheet([lead('Bea Cruz')]);
    await source.saveTyped('Security Lead', 'add', 'Dana Cole');
    cell.value = 'Bea Cruz';
    await expect(source.saveTyped('Security Lead', 'add', 'Eli Tan')).resolves.toEqual({ status: 'saved', names: ['Bea Cruz', 'Eli Tan'] });
    expect(cell.value).toBe('Bea Cruz, Eli Tan');
  });

  it('says a name is already on when only the read of it lags', async () => {
    const cell = stored('Bea Cruz');
    sheet([lead('Bea Cruz')]);
    await source.saveTyped('Security Lead', 'add', 'Dana Cole');
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual({ status: 'saved', names: ['Bea Cruz', 'Dana Cole'], unchanged: true });
    expect(cell.value).toBe('Bea Cruz, Dana Cole');
  });

  it('removes a name stored with extra spaces', async () => {
    const cell = stored('Juan  Cruz, Bea Cruz');
    sheet([lead('Juan  Cruz, Bea Cruz')]);
    await expect(source.saveTyped('Security Lead', 'remove', 'Juan Cruz')).resolves.toEqual({ status: 'saved', names: ['Bea Cruz'] });
    expect(cell.value).toBe('Bea Cruz');
  });

  it('suggests each name Rock finds once', async () => {
    mockSearch.mockResolvedValue([{ name: 'Dana Cole' }, { name: 'Dana Cole' }, { name: 'Dana Reyes' }]);
    await expect(source.searchPeople('Dana')).resolves.toEqual(['Dana Cole', 'Dana Reyes']);
    expect(mockSearch).toHaveBeenCalledWith('Dana');
  });

  it('creates the role row the first time, in role order', async () => {
    sheet([]);
    mockBulkSave.mockResolvedValue({ success: true });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual({ status: 'saved', names: ['Dana Cole'] });
    expect(mockBulkSave).toHaveBeenCalledWith(
      2291,
      [expect.objectContaining({ isNew: true, title: 'Roster: Security Lead', order: -91, attributeValues: { PLATFORM: 'Dana Cole' } })],
      [],
    );
  });

  it('does not say nothing changed, or save again, when a save may have reached the runsheet', async () => {
    const unconfirmed = { status: 'failed', error: ROLE_UNCONFIRMED };
    mockSaveField.mockResolvedValue(SAVED);
    sheet([lead('Bea Cruz')]);
    await source.saveTyped('Security Lead', 'add', 'Dana Cole');
    mockSaveField.mockClear();
    // The read still shows the old value, so a conflict here would be tried again on it.
    mockSaveField.mockResolvedValue({ status: 'failed', reason: 'rock-error', error: 'x' });
    await expect(source.saveTyped('Security Lead', 'add', 'Eli Tan')).resolves.toEqual(unconfirmed);
    expect(mockSaveField).toHaveBeenCalledTimes(1);

    sheet([]);
    mockBulkSave.mockClear();
    mockBulkSave.mockResolvedValue({ success: false, error: 'Some items failed to save' });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(unconfirmed);
    expect(mockBulkSave).toHaveBeenCalledTimes(1);
  });

  it('reports a conflict, a refused save, a signed-out create and an unreadable runsheet as nothing saved', async () => {
    const refused = { status: 'failed', error: TYPED_ROLE_REFUSAL };
    sheet([{ id: 55, title: 'Roster: Security Lead', attributeValues: {} }]);
    mockSaveField.mockResolvedValue({ status: 'conflict' });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(refused);
    mockSaveField.mockResolvedValue({ status: 'failed', reason: 'unauthorized', error: 'x' });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(refused);
    sheet([]);
    mockBulkSave.mockResolvedValue({ success: false, status: 403 });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(refused);
    mockDetails.mockResolvedValue({ success: false });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(refused);
  });
});

describe('on the real route', () => {
  const PLAN = fixturePlan({ canEdit: true });
  const route = (plan = PLAN) => (
    <ConnectedWorkspace
      plan={plan}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
    />
  );
  const roles = () => within(screen.getByRole('region', { name: 'Key roles' }));

  it('reads and saves a role through Rock, shows it at once and reloads the plan', async () => {
    mockGetTeam.mockResolvedValue({ status: 'ok', roleTitle: '', onRole: [], members: TEAM });
    mockChange.mockImplementation(async ({ personId }: { personId: number }) => ({
      status: 'saved',
      people: TEAM.filter((p) => p.personId === personId).map((p) => ({ ...p, hasPhoto: true })),
    }));
    const { rerender } = render(route());
    for (const [role, person] of [['Security Lead', PAOLO], ['Assistant Service Producers', TESS]] as const) {
      await press(roles().getByRole('button', { name: `${role}: Unfilled. Change` }));
      await press(await within(screen.getByRole('dialog', { name: role })).findByRole('button', { name: person.name }));
      await waitFor(() => expect(roles().getByRole('button', { name: `${role}: ${person.name}. Change` })).toBeInTheDocument());
      // The saved person's picture shows at once, before the plan is reloaded.
      expect(roles().getByRole('button', { name: `${role}: ${person.name}. Change` }).querySelector('.v3-face img')).toHaveAttribute(
        'src',
        `/api/v3/keyRoles/photo?channelId=${PLAN.channelId}&personId=${person.personId}`,
      );
      expect(mockChange).toHaveBeenLastCalledWith({ channelId: PLAN.channelId, roleTitle: `Roster: ${role}`, op: 'add', personId: person.personId });
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await settle();
    }
    expect(mockRouter.refresh).toHaveBeenCalledTimes(2);
    // The first role is still shown after the second save, until a reloaded plan speaks for both.
    expect(roles().getByRole('button', { name: 'Security Lead: Paolo Reyes. Change' })).toBeInTheDocument();
    rerender(route({ ...PLAN }));
    expect(roles().getByRole('button', { name: 'Security Lead: Unfilled. Change' })).toBeInTheDocument();
  });

  it('gives a viewer no picker', () => {
    render(route(fixturePlan({ canEdit: false })));
    expect(roles().queryByRole('button')).not.toBeInTheDocument();
  });
});
