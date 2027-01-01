/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import type { ConnectOverrides, HostConfig, HostId } from '@/connect-ai/own/connect-ai';
import { AppShell } from '../AppShell';
import { connectedHostIds, formatAssistantDate, formatAssistantMeta, formatAssistantUsed } from '../assistantText';
import { AssistantClockContext } from '../ConnectedAssistantsSection';
import type {
  ConnectedAssistant,
  EndConnectedAssistantResult,
  ReadConnectedAssistantsResult,
} from '../connectedAssistants';
import { shellFixtures } from '../fixtures';
import { PageHeader } from '../PageHeader';

const mockConfigs: Array<{ variant?: string; surface?: string; config?: ConnectOverrides }> = [];
const BUILT_IN_HOSTS: Record<HostId, HostConfig> = {
  claude: { state: 'available', href: 'https://claude.example/install' },
  chatgpt: { state: 'needs-admin', requestText: 'Please enable Runsheet.' },
  codex: { state: 'available', kind: 'app', href: 'codex://new?prompt=runsheet' },
  gemini: { state: 'available' },
};

jest.mock('@/connect-ai/connect-ai.js', () => ({}));
jest.mock('@/connect-ai/own/connect-ai', () => ({ hosts: BUILT_IN_HOSTS }));
jest.mock('@/connect-ai/own/connect-ai.js', () => ({ hosts: BUILT_IN_HOSTS }));
jest.mock('@/connect-ai/own/react', () => ({
  ConnectAi: ({ variant, surface, config, className }: { variant?: string; surface?: string; config?: ConnectOverrides; className?: string }) => {
    mockConfigs.push({ variant, surface, config });
    return (
      <div
        data-testid={surface === 'sheet' ? 'own-cai-sheet' : 'own-cai-rail'}
        data-variant={variant}
        data-surface={surface}
        data-connected={Object.keys(config?.hosts ?? {}).join(',')}
        className={className}
      />
    );
  },
}));
jest.mock('@/connect-ai/react', () => ({
  ConnectAi: ({ surface, className }: { variant?: string; surface?: string; className?: string }) => (
    <div data-testid={surface === 'sheet' ? 'legacy-cai-sheet' : 'legacy-cai-rail'} className={className} />
  ),
}));
jest.mock('../shell.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/') }));
const mockPathname = jest.mocked(usePathname);

const USER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test' };
const FIXED_NOW = new Date(2026, 11, 22, 12, 0, 0).getTime();
const at = (year: number, month: number, day: number, hour = 9, minute = 0) =>
  new Date(year, month - 1, day, hour, minute, 0).getTime();

const PERSON = 4101;
const OTHER_PERSON = 4102;
const OTHER_PERSON_LINE =
  'Nothing was disconnected. You are now signed in as someone else. Close this sheet and open it again.';

const CLAUDE: ConnectedAssistant = {
  id: 'a-claude',
  name: 'Claude',
  checked: true,
  since: at(2026, 12, 12),
  lastUsed: at(2026, 12, 22, 10),
};
const CODEX: ConnectedAssistant = {
  id: 'a-codex',
  name: 'Codex',
  checked: true,
  since: at(2026, 12, 3),
  lastUsed: at(2026, 12, 17, 10),
};
const CHATGPT: ConnectedAssistant = {
  id: 'a-chatgpt',
  name: 'ChatGPT',
  checked: true,
  since: at(2026, 11, 30),
  lastUsed: at(2026, 12, 21, 10),
};
const POCKET: ConnectedAssistant = {
  id: 'a-pocket',
  name: 'Pocket Helper',
  checked: false,
  since: at(2026, 12, 20),
  lastUsed: null,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderShell(props: Partial<Parameters<typeof AppShell>[0]> = {}) {
  return render(
    <AssistantClockContext.Provider value={() => FIXED_NOW}>
      <AppShell user={USER} {...props}>
        <PageHeader title="Home" sub="Sunday 13 December · Manila" />
        <p>Page body</p>
      </AppShell>
    </AssistantClockContext.Provider>,
  );
}

function openAccount() {
  fireEvent.click(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' })[0]);
  return screen.getByRole('dialog', { name: 'Account' });
}

function closeAccount() {
  fireEvent.keyDown(document, { key: 'Escape' });
}

// Enter as a browser handles it: the focused element gets the key, and a focused button is pressed.
function pressEnter() {
  const target = document.activeElement as HTMLElement;
  if (fireEvent.keyDown(target, { key: 'Enter' }) && target instanceof HTMLButtonElement) {
    fireEvent.click(target);
  }
}

function listHeading(dialog: HTMLElement) {
  return within(dialog).getByRole('heading', { level: 3, name: 'Connected assistants' });
}

beforeEach(() => {
  mockPathname.mockReturnValue('/');
  mockConfigs.length = 0;
});

describe('assistant date and host rules', () => {
  const now = at(2026, 12, 22, 0, 10);

  it('shows the year only when the local calendar year differs from now', () => {
    expect(formatAssistantDate(at(2026, 12, 12, 23, 59), now)).toBe('12 Dec');
    expect(formatAssistantDate(at(2025, 12, 12, 12, 0), now)).toBe('12 Dec 2025');
    expect(formatAssistantDate(at(2025, 12, 31, 23, 59), at(2026, 1, 1, 0, 1))).toBe('31 Dec 2025');
  });

  it.each([
    ['null', null, 'never used'],
    ['slight future skew', at(2026, 12, 23, 0, 5), 'used today'],
    ['same day earlier', at(2026, 12, 22, 0, 1), 'used today'],
    ['1 day (just before midnight yesterday)', at(2026, 12, 21, 23, 59), 'used yesterday'],
    ['2 days', at(2026, 12, 20, 23, 0), 'used 2 days ago'],
    ['13 days', at(2026, 12, 9, 12, 0), 'used 13 days ago'],
    ['14 days', at(2026, 12, 8, 12, 0), 'used 2 weeks ago'],
    ['20 days', at(2026, 12, 2, 12, 0), 'used 2 weeks ago'],
    ['21 days', at(2026, 12, 1, 12, 0), 'used 3 weeks ago'],
    ['59 days', at(2026, 10, 24, 12, 0), 'used 8 weeks ago'],
    ['60 days', at(2026, 10, 23, 12, 0), 'used 2 months ago'],
    ['89 days', at(2026, 9, 24, 12, 0), 'used 2 months ago'],
    ['90 days', at(2026, 9, 23, 12, 0), 'used 3 months ago'],
  ])('formats last used at border: %s', (_label, lastUsed, expected) => {
    expect(formatAssistantUsed(lastUsed, now)).toBe(expected);
  });

  it('joins connected date and last used with a middle dot', () => {
    expect(formatAssistantMeta(CLAUDE, FIXED_NOW)).toBe('Since 12 Dec · used today');
    expect(formatAssistantMeta(POCKET, FIXED_NOW)).toBe('Since 20 Dec · never used');
    const sendsTo = 'pockethelper.example';
    expect(formatAssistantMeta({ ...POCKET, sendsTo }, FIXED_NOW)).toBe('Since 20 Dec · never used · sends to pockethelper.example');
    expect(formatAssistantMeta({ ...CLAUDE, sendsTo }, FIXED_NOW)).toBe('Since 12 Dec · used today');
    expect(
      formatAssistantMeta({ since: at(2025, 12, 12), lastUsed: at(2026, 12, 21, 10) }, FIXED_NOW),
    ).toBe('Since 12 Dec 2025 · used yesterday');
  });

  it('handles non-finite timestamps safely', () => {
    expect(formatAssistantDate(Number.NaN, now)).toBe('');
    expect(formatAssistantDate(at(2026, 12, 12), Number.POSITIVE_INFINITY)).toBe('');
    expect(formatAssistantUsed(Number.NaN, now)).toBe('never used');
    expect(formatAssistantUsed(at(2026, 12, 12), Number.NaN)).toBe('never used');
    expect(formatAssistantMeta({ since: Number.NaN, lastUsed: null }, now)).toBe('never used');
  });

  it('counts only checked assistants whose names match Claude, ChatGPT, Codex or Antigravity exactly', () => {
    expect(
      connectedHostIds([
        { ...CLAUDE, checked: false },
        { ...CLAUDE, id: 'c2', name: 'Claude Code', checked: true },
        { ...CLAUDE, id: 'c3', name: 'claude', checked: true },
        { ...CLAUDE, id: 'c4', name: 'Claude ', checked: true },
        POCKET,
        CODEX,
        CHATGPT,
        CODEX,
      ]),
    ).toEqual(['chatgpt', 'codex']);
  });

  it('counts Gemini only for a checked connection named Antigravity', () => {
    const antigravity = { ...CLAUDE, id: 'a-antigravity', name: 'Antigravity' };
    expect(connectedHostIds([antigravity, CLAUDE])).toEqual(['claude', 'gemini']);
    expect(connectedHostIds([{ ...antigravity, checked: false }])).toEqual([]);
    expect(connectedHostIds([{ ...antigravity, name: 'Gemini' }, { ...antigravity, name: 'antigravity' }])).toEqual([]);
  });
});

describe('Connected assistants in the Account sheet', () => {
  it('reads nothing and keeps the sheet unchanged without the assistants prop', async () => {
    renderShell({ ownButton: true });
    const dialog = openAccount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(within(dialog).queryByText('Connected assistants')).toBeNull();
    expect(within(dialog).getByRole('link', { name: 'Sign out' })).not.toHaveClass('v3-acct-out-wide');
  });

  it('places Connected assistants between Connect AI and Sign out, and reads only when opened', async () => {
    const read = jest.fn<Promise<ReadConnectedAssistantsResult>, []>(async () => ({
      ok: true,
      person: PERSON,
      assistants: [CLAUDE, POCKET],
    }));
    const end = jest.fn<Promise<EndConnectedAssistantResult>, [string]>(async () => ({ ok: true }));
    renderShell({ connectAi: true, assistants: { read, end } });
    expect(read).not.toHaveBeenCalled();

    const dialog = openAccount();
    const heading = await within(dialog).findByRole('heading', { level: 3, name: 'Connected assistants' });
    const body = dialog.querySelector('.v3-sheet-b')!;
    const ai = body.querySelector('.v3-acct-ai')!;
    const section = heading.closest('section')!;
    const signOut = body.querySelector('.v3-acct-out')!;
    expect(ai.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(signOut).toHaveClass('v3-acct-out-wide');

    expect(await within(dialog).findByText('Claude')).toBeInTheDocument();
    expect(within(dialog).getByText('Since 12 Dec · used today')).toBeInTheDocument();
    expect(within(dialog).getByText('Pocket Helper')).toBeInTheDocument();
    expect(within(dialog).getByText('Not checked by Favor').closest('.v3-tag')).toHaveClass('v3-tag-warn');
    expect(within(dialog).getByText('Since 20 Dec · never used')).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
    expect(within(dialog).queryByText(/sends to/i)).toBeNull();
  });

  it('shows the heading and one aria-busy placeholder row while reading', async () => {
    const pending = deferred<ReadConnectedAssistantsResult>();
    renderShell({ assistants: { read: () => pending.promise, end: async () => ({ ok: true }) } });
    const dialog = openAccount();
    const section = within(dialog).getByRole('heading', { level: 3, name: 'Connected assistants' }).closest('section')!;
    expect(section).toHaveAttribute('aria-busy', 'true');
    expect(section.querySelectorAll('ul.v3-pg-sk > li')).toHaveLength(1);

    await act(async () => {
      pending.resolve({ ok: true, person: PERSON, assistants: [] });
    });
    await waitFor(() => {
      expect(within(dialog).queryByRole('heading', { name: 'Connected assistants' })).toBeNull();
    });
  });

  it('shows no section when nothing is connected', async () => {
    renderShell({ assistants: { read: async () => ({ ok: true, person: PERSON, assistants: [] }), end: async () => ({ ok: true }) } });
    const dialog = openAccount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(within(dialog).queryByText('Connected assistants')).toBeNull();
  });

  it('handles disconnecting, blocks a double press, disables siblings, removes the row and moves focus', async () => {
    const pendingEnd = deferred<EndConnectedAssistantResult>();
    const end = jest.fn(() => pendingEnd.promise);
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }),
        end,
      },
    });
    const dialog = openAccount();
    const buttons = await within(dialog).findAllByRole('button', { name: /^Disconnect / });
    expect(buttons).toHaveLength(2);

    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[0]);
    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith('a-claude', PERSON);

    const busyButton = within(dialog).getByRole('button', { name: 'Disconnecting Claude' });
    expect(busyButton).toHaveAttribute('aria-busy', 'true');
    expect(busyButton).toHaveAttribute('aria-disabled', 'true');
    expect(busyButton).not.toBeDisabled();
    expect(busyButton.querySelector('.v3-spin')).not.toBeNull();
    expect(buttons[1]).toBeDisabled();

    fireEvent.click(busyButton);
    expect(end).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingEnd.resolve({ ok: true });
    });

    expect(within(dialog).queryByText('Claude')).toBeNull();
    const status = within(dialog).getByRole('status');
    expect(status).toHaveTextContent('Claude disconnected. It can no longer use Runsheet.');
    expect(status.firstElementChild).toHaveClass('v3-note', 'v3-note-ok', 'ai-conn-ok');
    const remaining = within(dialog).getAllByRole('button', { name: /^Disconnect / });
    expect(remaining).toHaveLength(1);
    expect(document.activeElement).toBe(listHeading(dialog));

    // Done line is cleared the next time the sheet opens.
    closeAccount();
    const reopened = openAccount();
    await within(reopened).findByText('Claude');
    expect(within(reopened).getByRole('status')).toBeEmptyDOMElement();
  });

  it('moves focus to the list heading, not to another Disconnect button, wherever the removed row was', async () => {
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CHATGPT, CODEX] }),
        end: async () => ({ ok: true }),
      },
    });
    const dialog = openAccount();
    let buttons = await within(dialog).findAllByRole('button', { name: /^Disconnect / });
    // A middle row, then the last row.
    buttons[1].focus();
    fireEvent.click(buttons[1]);
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('ChatGPT disconnected.');
    });
    buttons = within(dialog).getAllByRole('button', { name: /^Disconnect / });
    expect(buttons).toHaveLength(2);
    expect(listHeading(dialog)).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(listHeading(dialog));

    buttons[1].focus();
    fireEvent.click(buttons[1]);
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('Codex disconnected.');
    });
    buttons = within(dialog).getAllByRole('button', { name: /^Disconnect / });
    expect(buttons).toHaveLength(1);
    expect(document.activeElement).toBe(listHeading(dialog));
  });

  it('disconnects only one assistant when Enter is pressed again after a disconnect', async () => {
    const end = jest.fn<Promise<EndConnectedAssistantResult>, [string, number]>(async () => ({ ok: true }));
    renderShell({
      assistants: { read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }), end },
    });
    const dialog = openAccount();
    (await within(dialog).findByRole('button', { name: 'Disconnect Claude' })).focus();

    pressEnter();
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('Claude disconnected.');
    });
    await act(async () => {
      pressEnter();
    });

    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith('a-claude', PERSON);
    expect(document.activeElement).toBe(listHeading(dialog));
  });

  it('disconnects nothing when Enter is pressed again after Try again loads the list', async () => {
    const reload = deferred<ReadConnectedAssistantsResult>();
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockResolvedValueOnce({ ok: false })
      .mockReturnValueOnce(reload.promise);
    const end = jest.fn<Promise<EndConnectedAssistantResult>, [string, number]>(async () => ({ ok: true }));
    renderShell({ assistants: { read, end } });
    const dialog = openAccount();
    (await within(dialog).findByRole('button', { name: 'Try again' })).focus();

    pressEnter();
    // The heading shown while reading cannot take the focus.
    expect(listHeading(dialog)).not.toHaveAttribute('tabindex');
    await act(async () => {
      reload.resolve({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] });
    });
    await act(async () => {
      pressEnter();
    });

    expect(end).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(listHeading(dialog));
  });

  it.each<[string, ReadConnectedAssistantsResult]>([
    ['loads the list', { ok: true, person: PERSON, assistants: [CLAUDE] }],
    ['fails again', { ok: false }],
  ])('does not take the focus back from another control when Try again %s', async (_label, answer) => {
    const reload = deferred<ReadConnectedAssistantsResult>();
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockResolvedValueOnce({ ok: false })
      .mockReturnValueOnce(reload.promise);
    renderShell({ assistants: { read, end: async () => ({ ok: true }) } });
    const dialog = openAccount();
    const retry = await within(dialog).findByRole('button', { name: 'Try again' });
    // A failed read's heading cannot take the focus either.
    expect(listHeading(dialog)).not.toHaveAttribute('tabindex');
    retry.focus();
    fireEvent.click(retry);
    const signOut = within(dialog).getByRole('link', { name: 'Sign out' });
    signOut.focus();

    await act(async () => {
      reload.resolve(answer);
    });

    expect(document.activeElement).toBe(signOut);
  });

  it('moves focus to the dialog when Try again loads an empty list', async () => {
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, person: PERSON, assistants: [] });
    renderShell({ assistants: { read, end: async () => ({ ok: true }) } });
    const dialog = openAccount();
    const retry = await within(dialog).findByRole('button', { name: 'Try again' });
    retry.focus();
    await act(async () => {
      fireEvent.click(retry);
    });

    expect(within(dialog).queryByRole('heading', { name: 'Connected assistants' })).toBeNull();
    expect(document.activeElement).toBe(dialog);
  });

  it('does not steal focus if the user moved focus away while disconnect was pending', async () => {
    const pendingEnd = deferred<EndConnectedAssistantResult>();
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }),
        end: () => pendingEnd.promise,
      },
    });
    const dialog = openAccount();
    const buttons = await within(dialog).findAllByRole('button', { name: /^Disconnect / });
    buttons[0].focus();
    fireEvent.click(buttons[0]);
    const signOut = within(dialog).getByRole('link', { name: 'Sign out' });
    signOut.focus();
    expect(document.activeElement).toBe(signOut);

    await act(async () => {
      pendingEnd.resolve({ ok: true });
    });
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Claude disconnected.');
    expect(document.activeElement).toBe(signOut);
  });

  it('moves focus to the dialog and hides the section when the last assistant is disconnected', async () => {
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE] }),
        end: async () => ({ ok: true }),
      },
    });
    const dialog = openAccount();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect Claude' }));

    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('Claude disconnected. It can no longer use Runsheet.');
    });
    expect(within(dialog).queryByRole('heading', { name: 'Connected assistants' })).toBeNull();
    expect(document.activeElement).toBe(dialog);
  });

  it('keeps the row, clears the alert while retrying, and restores buttons when disconnect returns { ok: false } or throws', async () => {
    const secondEnd = deferred<EndConnectedAssistantResult>();
    const end = jest
      .fn<Promise<EndConnectedAssistantResult>, [string]>()
      .mockResolvedValueOnce({ ok: false })
      .mockReturnValueOnce(secondEnd.promise);
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }),
        end,
      },
    });
    const dialog = openAccount();
    const buttons = await within(dialog).findAllByRole('button', { name: /^Disconnect / });
    const first = buttons[0];
    const second = buttons[1];

    first.focus();
    fireEvent.click(first);
    const alert = await within(dialog).findByRole('alert');
    expect(document.activeElement).toBe(first);
    expect(alert).toHaveTextContent('Could not disconnect Claude. Try again.');
    expect(within(dialog).getByText('Claude')).toBeInTheDocument();

    fireEvent.click(first);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(first).toHaveAttribute('aria-busy', 'true');
    expect(second).toBeDisabled();

    await act(async () => {
      secondEnd.reject(new Error('network down'));
    });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not disconnect Claude. Try again.');
    expect(end).toHaveBeenCalledTimes(2);
    expect(first).not.toHaveAttribute('aria-busy');
    expect(first).not.toHaveAttribute('aria-disabled');
    expect(second).not.toBeDisabled();
    expect(document.activeElement).toBe(first);
  });

  it('shows the confirmation banner and fallback label for an empty assistant name', async () => {
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [{ ...CLAUDE, name: '   ' }] }),
        end: async () => ({ ok: true }),
      },
    });
    const dialog = openAccount();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect Assistant' }));
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'Assistant disconnected. It can no longer use Runsheet.',
    );
  });

  it('shows the error line and Try again when read fails or throws, retries on press, and restores focus', async () => {
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ ok: true, person: PERSON, assistants: [CODEX] });
    renderShell({ assistants: { read, end: async () => ({ ok: true }) } });
    const dialog = openAccount();

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not load your assistants.');
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Connected assistants' })).toBeInTheDocument();

    const retry1 = within(dialog).getByRole('button', { name: 'Try again' });
    retry1.focus();
    fireEvent.click(retry1);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not load your assistants.');
    const retry2 = within(dialog).getByRole('button', { name: 'Try again' });
    expect(document.activeElement).toBe(retry2);

    fireEvent.click(retry2);
    expect(await within(dialog).findByText('Codex')).toBeInTheDocument();
    expect(document.activeElement).toBe(listHeading(dialog));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('ignores late read answers after close and older read answers after newer ones', async () => {
    const firstRead = deferred<ReadConnectedAssistantsResult>();
    const secondRead = deferred<ReadConnectedAssistantsResult>();
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(secondRead.promise);
    renderShell({ assistants: { read, end: async () => ({ ok: true }) } });

    openAccount();
    closeAccount();

    const reopened = openAccount();
    await act(async () => {
      secondRead.resolve({ ok: true, person: PERSON, assistants: [CODEX] });
    });
    expect(await within(reopened).findByText('Codex')).toBeInTheDocument();

    await act(async () => {
      firstRead.resolve({ ok: true, person: PERSON, assistants: [CLAUDE] });
    });
    expect(within(reopened).getByText('Codex')).toBeInTheDocument();
    expect(within(reopened).queryByText('Claude')).toBeNull();
  });

  it('ignores late failed or rejected read answers after close and reopen', async () => {
    const firstRead = deferred<ReadConnectedAssistantsResult>();
    const secondRead = deferred<ReadConnectedAssistantsResult>();
    const thirdRead = deferred<ReadConnectedAssistantsResult>();
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(secondRead.promise)
      .mockReturnValueOnce(thirdRead.promise);
    renderShell({ assistants: { read, end: async () => ({ ok: true }) } });

    openAccount();
    closeAccount();
    openAccount();
    closeAccount();
    const reopened = openAccount();

    await act(async () => {
      thirdRead.resolve({ ok: true, person: PERSON, assistants: [CODEX] });
    });
    expect(await within(reopened).findByText('Codex')).toBeInTheDocument();

    await act(async () => {
      firstRead.resolve({ ok: false });
      secondRead.reject(new Error('stale failure'));
    });
    expect(within(reopened).getByText('Codex')).toBeInTheDocument();
    expect(within(reopened).queryByRole('alert')).toBeNull();
  });

  it('ignores a late end answer in the reopened sheet, but refreshes the rail dot when end succeeded', async () => {
    const pendingEnd = deferred<EndConnectedAssistantResult>();
    let items: ConnectedAssistant[] = [CLAUDE, CODEX];
    const read = jest.fn<Promise<ReadConnectedAssistantsResult>, []>(async () => ({
      ok: true,
      person: PERSON,
      assistants: items.map((item) => ({ ...item })),
    }));
    renderShell({
      ownButton: true,
      assistants: {
        read,
        end: () => pendingEnd.promise,
      },
    });
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'claude,codex');
    });

    const dialog = openAccount();
    fireEvent.click((await within(dialog).findAllByRole('button', { name: /^Disconnect / }))[0]);
    closeAccount();

    const reopened = openAccount();
    await within(reopened).findByText('Claude');
    items = [CODEX];
    await act(async () => {
      pendingEnd.resolve({ ok: true });
      await Promise.resolve();
    });
    // The reopened sheet ignores the late end result for its own banner/rows.
    expect(within(reopened).getByText('Claude')).toBeInTheDocument();
    expect(within(reopened).getByRole('status')).toBeEmptyDOMElement();
    // Meanwhile the rail dot refreshes so it no longer shows Claude as connected.
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'codex');
    });
  });

  it('ignores a late failed or rejected end answer after the sheet was closed and reopened', async () => {
    const pendingEnd = deferred<EndConnectedAssistantResult>();
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }),
        end: () => pendingEnd.promise,
      },
    });
    const dialog = openAccount();
    fireEvent.click((await within(dialog).findAllByRole('button', { name: /^Disconnect / }))[0]);
    closeAccount();

    const reopened = openAccount();
    await within(reopened).findByText('Claude');
    await act(async () => {
      pendingEnd.reject(new Error('late error'));
    });
    expect(within(reopened).getByText('Claude')).toBeInTheDocument();
    expect(within(reopened).queryByRole('alert')).toBeNull();
  });
  it('sends the person the list was read for, and the person of a later read after a reopen', async () => {
    const end = jest.fn<Promise<EndConnectedAssistantResult>, [string, number]>(async () => ({ ok: true }));
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockResolvedValueOnce({ ok: true, person: PERSON, assistants: [CLAUDE] })
      .mockResolvedValueOnce({ ok: true, person: OTHER_PERSON, assistants: [CODEX] });
    renderShell({ assistants: { read, end } });

    const dialog = openAccount();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect Claude' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('Claude disconnected.');
    });
    expect(end).toHaveBeenLastCalledWith('a-claude', PERSON);

    closeAccount();
    const reopened = openAccount();
    fireEvent.click(await within(reopened).findByRole('button', { name: 'Disconnect Codex' }));
    await waitFor(() => {
      expect(within(reopened).getByRole('status')).toHaveTextContent('Codex disconnected.');
    });
    expect(end).toHaveBeenLastCalledWith('a-codex', OTHER_PERSON);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps the row and shows the other-person line, with no done line, when the browser is signed in as someone else', async () => {
    const end = jest.fn<Promise<EndConnectedAssistantResult>, [string, number]>(async () => ({
      ok: false,
      why: 'other-person',
    }));
    renderShell({
      assistants: { read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }), end },
    });

    const dialog = openAccount();
    const button = await within(dialog).findByRole('button', { name: 'Disconnect Claude' });
    button.focus();
    fireEvent.click(button);
    const alert = await within(dialog).findByRole('alert');
    expect(document.activeElement).toBe(button);
    expect(alert.textContent).toBe(OTHER_PERSON_LINE);
    expect(within(alert.closest('li')!).getByText('Claude')).toBeInTheDocument();
    expect(within(dialog).getByText('Codex')).toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toBeEmptyDOMElement();
    expect(within(dialog).getByRole('button', { name: 'Disconnect Claude' })).not.toHaveAttribute('aria-busy');
    expect(end).toHaveBeenCalledWith('a-claude', PERSON);
  });

  it('names each Disconnect button after its assistant, and the busy one while it runs', async () => {
    const pendingEnd = deferred<EndConnectedAssistantResult>();
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }),
        end: () => pendingEnd.promise,
      },
    });

    const dialog = openAccount();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect Claude' }));
    expect(within(dialog).getByRole('button', { name: 'Disconnecting Claude' })).toHaveTextContent(/^Disconnecting$/);
    expect(within(dialog).getByRole('button', { name: 'Disconnect Codex' })).toBeDisabled();

    await act(async () => {
      pendingEnd.resolve({ ok: true });
    });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Claude disconnected.');
    expect(within(dialog).getByRole('button', { name: 'Disconnect Codex' })).toHaveTextContent(/^Disconnect$/);
  });

  it('sends the person of the newest read, not of a stale read that settles later', async () => {
    const firstRead = deferred<ReadConnectedAssistantsResult>();
    const secondRead = deferred<ReadConnectedAssistantsResult>();
    const end = jest.fn<Promise<EndConnectedAssistantResult>, [string, number]>(async () => ({ ok: true }));
    const read = jest
      .fn<Promise<ReadConnectedAssistantsResult>, []>()
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(secondRead.promise);
    renderShell({ assistants: { read, end } });

    openAccount();
    closeAccount();
    const reopened = openAccount();
    await act(async () => {
      secondRead.resolve({ ok: true, person: OTHER_PERSON, assistants: [CODEX] });
    });
    fireEvent.click(await within(reopened).findByRole('button', { name: 'Disconnect Codex' }));
    await act(async () => {
      firstRead.resolve({ ok: true, person: PERSON, assistants: [CLAUDE] });
    });

    expect(end).toHaveBeenCalledWith('a-codex', OTHER_PERSON);
    await waitFor(() => {
      expect(within(reopened).getByRole('status')).toHaveTextContent('Codex disconnected.');
    });
    expect(within(reopened).queryByText('Claude')).toBeNull();
  });

  it('keeps one status element in the open sheet and fills that same element when a disconnect is done', async () => {
    renderShell({
      assistants: {
        read: async () => ({ ok: true, person: PERSON, assistants: [CLAUDE, CODEX] }),
        end: async () => ({ ok: true }),
      },
    });

    const dialog = openAccount();
    const status = within(dialog).getByRole('status');
    expect(status).toBeEmptyDOMElement();

    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect Claude' }));
    await waitFor(() => {
      expect(status).toHaveTextContent('Claude disconnected. It can no longer use Runsheet.');
    });
    expect(within(dialog).getByRole('status')).toBe(status);
  });
});

describe('ownButton dot rules', () => {
  it('reads once on mount, shares config with both rail and sheet, keeps config identity on unchanged refresh, and updates on change', async () => {
    const thirdRead = deferred<ReadConnectedAssistantsResult>();
    let items: ConnectedAssistant[] = [CLAUDE, POCKET];
    let readCount = 0;
    const read = jest.fn<Promise<ReadConnectedAssistantsResult>, []>(() => {
      readCount += 1;
      if (readCount === 3) return thirdRead.promise;
      return Promise.resolve({ ok: true, person: PERSON, assistants: items.map((item) => ({ ...item })) });
    });
    const end = jest.fn<Promise<EndConnectedAssistantResult>, [string]>(async (id) => {
      items = items.filter((item) => item.id !== id);
      return { ok: true };
    });

    renderShell({ ownButton: true, assistants: { read, end } });
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'claude');
    });
    expect(read).toHaveBeenCalledTimes(1);

    const firstConfig = mockConfigs.filter((c) => c.variant !== 'row').at(-1)?.config;
    expect(firstConfig).toEqual({
      hosts: {
        claude: { ...BUILT_IN_HOSTS.claude, state: 'connected' },
      },
    });

    // Opening the sheet gives the sheet button the exact same config object.
    const dialog = openAccount();
    expect(screen.getByTestId('own-cai-sheet')).toHaveAttribute('data-connected', 'claude');
    expect(mockConfigs.filter((c) => c.variant === 'row').at(-1)?.config).toBe(firstConfig);

    // Disconnecting an unchecked assistant resolves refresh #3 with the same connected host set -> same object reference.
    const disconnectButtons = await within(dialog).findAllByRole('button', { name: /^Disconnect / });
    fireEvent.click(disconnectButtons[1]);
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('Pocket Helper disconnected.');
    });
    await waitFor(() => {
      expect(read).toHaveBeenCalledTimes(3);
    });
    await act(async () => {
      thirdRead.resolve({ ok: true, person: PERSON, assistants: [CLAUDE] });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockConfigs.filter((c) => c.variant !== 'row').at(-1)?.config).toBe(firstConfig);
    expect(mockConfigs.filter((c) => c.variant === 'row').at(-1)?.config).toBe(firstConfig);

    // Disconnecting Claude refreshes the dot and removes claude on both rail and sheet (config becomes undefined).
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect Claude' }));
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', '');
      expect(screen.getByTestId('own-cai-sheet')).toHaveAttribute('data-connected', '');
    });
    expect(mockConfigs.filter((c) => c.variant !== 'row').at(-1)?.config).toBeUndefined();
    expect(mockConfigs.filter((c) => c.variant === 'row').at(-1)?.config).toBeUndefined();
  });

  it('clears the dot with no message when the initial or refresh dot read returns { ok: false } or throws', async () => {
    const refreshRead = deferred<ReadConnectedAssistantsResult>();
    let readCount = 0;
    const read = jest.fn<Promise<ReadConnectedAssistantsResult>, []>(() => {
      readCount += 1;
      if (readCount === 1) return Promise.resolve({ ok: true, person: PERSON, assistants: [CLAUDE, POCKET] });
      if (readCount === 2) return Promise.resolve({ ok: true, person: PERSON, assistants: [CLAUDE, POCKET] });
      return refreshRead.promise;
    });
    renderShell({
      ownButton: true,
      assistants: { read, end: async () => ({ ok: true }) },
    });
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'claude');
    });

    const dialog = openAccount();
    fireEvent.click((await within(dialog).findAllByRole('button', { name: /^Disconnect / }))[1]);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    await act(async () => {
      refreshRead.resolve({ ok: false });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', '');
    });
    expect(screen.queryByRole('alert')).toBeNull();

    // Rejected refresh read clears an active dot with no alert.
    const refreshReject = deferred<ReadConnectedAssistantsResult>();
    let rejectReadCount = 0;
    const rejectRead = jest.fn<Promise<ReadConnectedAssistantsResult>, []>(() => {
      rejectReadCount += 1;
      if (rejectReadCount === 1) return Promise.resolve({ ok: true, person: PERSON, assistants: [CLAUDE, POCKET] });
      if (rejectReadCount === 2) return Promise.resolve({ ok: true, person: PERSON, assistants: [CLAUDE, POCKET] });
      return refreshReject.promise;
    });
    const { unmount } = renderShell({
      ownButton: true,
      assistants: { read: rejectRead, end: async () => ({ ok: true }) },
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('own-cai-rail').at(-1)).toHaveAttribute('data-connected', 'claude');
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' }).at(-1)!);
    const secondDialog = screen.getAllByRole('dialog', { name: 'Account' }).at(-1)!;
    fireEvent.click(await within(secondDialog).findByRole('button', { name: 'Disconnect Pocket Helper' }));
    await waitFor(() => expect(rejectRead).toHaveBeenCalledTimes(3));
    await act(async () => {
      refreshReject.reject(new Error('offline'));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('own-cai-rail').at(-1)).toHaveAttribute('data-connected', '');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    unmount();
  });

  it('ignores an older dot read (resolved or rejected) that settles after a newer dot read', async () => {
    const firstDot = deferred<ReadConnectedAssistantsResult>();
    const secondDot = deferred<ReadConnectedAssistantsResult>();
    let readCount = 0;
    const read = jest.fn<Promise<ReadConnectedAssistantsResult>, []>(() => {
      readCount += 1;
      if (readCount === 1) return firstDot.promise;
      if (readCount === 2) return Promise.resolve({ ok: true, person: PERSON, assistants: [POCKET] });
      return secondDot.promise;
    });
    const { unmount } = renderShell({
      ownButton: true,
      assistants: { read, end: async () => ({ ok: true }) },
    });

    const dialog = openAccount();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Disconnect Pocket Helper' }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));

    await act(async () => {
      secondDot.resolve({ ok: true, person: PERSON, assistants: [CODEX] });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'codex');
    });

    await act(async () => {
      firstDot.resolve({ ok: true, person: PERSON, assistants: [CLAUDE] });
      await Promise.resolve();
    });
    expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'codex');
    unmount();

    // A stale rejected earlier dot read must not clear the newer valid dot either.
    const staleReject = deferred<ReadConnectedAssistantsResult>();
    const newerDot = deferred<ReadConnectedAssistantsResult>();
    let seqCount = 0;
    const seqRead = jest.fn<Promise<ReadConnectedAssistantsResult>, []>(() => {
      seqCount += 1;
      if (seqCount === 1) return staleReject.promise;
      if (seqCount === 2) return Promise.resolve({ ok: true, person: PERSON, assistants: [POCKET] });
      return newerDot.promise;
    });
    renderShell({
      ownButton: true,
      assistants: { read: seqRead, end: async () => ({ ok: true }) },
    });
    const dlg = openAccount();
    fireEvent.click(await within(dlg).findByRole('button', { name: 'Disconnect Pocket Helper' }));
    await waitFor(() => expect(seqRead).toHaveBeenCalledTimes(3));
    await act(async () => {
      newerDot.resolve({ ok: true, person: PERSON, assistants: [CODEX] });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'codex');
    });
    await act(async () => {
      staleReject.reject(new Error('stale offline'));
      await Promise.resolve();
    });
    expect(screen.getByTestId('own-cai-rail')).toHaveAttribute('data-connected', 'codex');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('S3 gallery fixtures', () => {
  it.each([
    ['S3-one', 'Claude'],
    ['S3-two', 'Codex'],
    ['S3-unknown', 'Not checked by Favor'],
    ['S3-many', 'Pocket Helper for Ministry Teams, Volunteers and Everyone Else (beta)'],
    ['S3-busy', 'Disconnecting'],
    ['S3-done', 'Claude disconnected. It can no longer use Runsheet.'],
    ['S3-error', 'Could not disconnect Claude. Try again.'],
    ['S3-switched', OTHER_PERSON_LINE],
    ['S3-unread', 'Could not load your assistants.'],
  ])('%s opens Home with the Account sheet showing %s', async (id, text) => {
    const Fixture = shellFixtures[id];
    render(<Fixture />);
    const dialog = await screen.findByRole('dialog', { name: 'Account' }, { timeout: 10000 });
    expect(await within(dialog).findByText(text, undefined, { timeout: 10000 })).toBeInTheDocument();
  });

  it('S3-loading opens Home with the Account sheet in an aria-busy placeholder state', async () => {
    const Fixture = shellFixtures['S3-loading'];
    render(<Fixture />);
    const dialog = await screen.findByRole('dialog', { name: 'Account' }, { timeout: 10000 });
    const heading = await within(dialog).findByRole('heading', { level: 3, name: 'Connected assistants' }, { timeout: 10000 });
    const section = heading.closest('section')!;
    expect(section).toHaveAttribute('aria-busy', 'true');
    expect(section.querySelectorAll('ul.v3-pg-sk > li')).toHaveLength(1);
  });

  it('S3-empty opens Home with the Account sheet showing no Connected assistants section', async () => {
    const Fixture = shellFixtures['S3-empty'];
    render(<Fixture />);
    const dialog = await screen.findByRole('dialog', { name: 'Account' }, { timeout: 10000 });
    // The empty read answers on a later task. Let it finish before checking the closed state.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await waitFor(() => {
      expect(within(dialog).queryByRole('heading', { level: 3, name: 'Connected assistants' })).toBeNull();
    });
    expect(within(dialog).getByRole('link', { name: 'Sign out' })).toHaveClass('v3-acct-out-wide');
    expect(dialog.querySelector('section.ai-conn')).toBeNull();
    expect(dialog.querySelector('[aria-busy="true"]')).toBeNull();
    expect(within(dialog).getByRole('status')).toBeEmptyDOMElement();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});
