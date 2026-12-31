/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { holdDevice, mayUseDevice, passDevice, sendAsMine } from '@/v3/offline/deviceTurn';
import { AppShell } from '../AppShell';
import { loadAgain } from '../loadAgain';
import { resetReadAccessForTests } from '../readAccess';

/*
 * Tabs tell each other who was let in, so that a tab left open learns of another person also when the browser refuses
 * storage, or the device store hangs and no turn is written (issues 595 and 647).
 */
jest.mock('next/navigation', () => ({ usePathname: () => '/services', useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('../loadAgain', () => ({ loadAgain: jest.fn() }));
jest.mock('@/v3/offline/store', () => ({ ...jest.requireActual('@/v3/offline/store'), getOfflineStore: () => new Promise(() => undefined) }));

/** jsdom has no BroadcastChannel. As in a browser, a message reaches every channel of the name but the sender's own. */
class Channel extends EventTarget {
  static open: Channel[] = [];
  constructor(readonly name: string) {
    super();
    Channel.open.push(this);
  }
  close() {
    Channel.open = Channel.open.filter((other) => other !== this);
  }
  postMessage(data: unknown) {
    for (const other of Channel.open) if (other !== this && other.name === this.name) other.dispatchEvent(new MessageEvent('message', { data }));
  }
}

const at = (second: number) => new Date(Date.UTC(2026, 11, 12) + second * 1000).toISOString();
const shell = (personId: number, second: number) => (
  <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} confirmed={{ personId, campuses: ['MNL'], accessStamp: String(personId) }} readAt={at(second)}>
    <p>Page of Rina</p>
  </AppShell>
);
/** Another tab of this browser: its own modules. */
function otherTab() {
  let tab!: typeof import('@/v3/offline/deviceTurn');
  jest.isolateModules(() => {
    tab = jest.requireActual('@/v3/offline/deviceTurn');
  });
  return tab;
}
/** Every use of the browser's storage throws. */
function refuseStorage() {
  const refuse = () => {
    throw new DOMException('refused', 'SecurityError');
  };
  for (const call of ['getItem', 'setItem', 'removeItem'] as const) jest.spyOn(Storage.prototype, call).mockImplementation(refuse);
}

beforeEach(() => {
  Channel.open = [];
  resetReadAccessForTests();
  jest.mocked(loadAgain).mockClear();
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => null })) as unknown as typeof fetch;
});
beforeAll(() => void Object.assign(globalThis, { BroadcastChannel: Channel }));
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});
afterAll(() => void Reflect.deleteProperty(globalThis, 'BroadcastChannel'));

describe.each([['refused', true], ['there, but with no turn written', false]])('with storage %s', (_name, refused) => {
  beforeEach(() => {
    if (refused) refuseStorage();
  });

  it('names nobody and shows no page as soon as another person is let in elsewhere, sends nothing, and loads the app once', async () => {
    jest.useFakeTimers();
    render(shell(4021, 1));
    expect(screen.getByText('Page of Rina')).toBeInTheDocument();
    expect(screen.getAllByText('Rina Torres').length).toBeGreaterThan(0);

    act(() => otherTab().sayWhoIsIn(5150, at(2)));
    expect(screen.queryByText('Page of Rina')).not.toBeInTheDocument();
    expect(screen.queryByText('Rina Torres')).not.toBeInTheDocument();
    expect(mayUseDevice()).toBe(false);
    const send = jest.fn(async () => undefined);
    void sendAsMine(send);
    expect(send).not.toHaveBeenCalled();
    act(() => void jest.advanceTimersByTime(10_000));
    expect(loadAgain).toHaveBeenCalledTimes(1);
  });

  it('stays as it is when the same person opens another tab', () => {
    render(shell(4021, 1));
    act(() => otherTab().sayWhoIsIn(4021, at(2)));
    expect(screen.getByText('Page of Rina')).toBeInTheDocument();
    expect(mayUseDevice()).toBe(true);
  });

  it('is not ended by an older tab, and tells that tab who is here now', () => {
    const older = otherTab();
    const moved = jest.fn();
    older.holdDevice();
    older.sayWhoIsIn(5150, at(1));
    const stop = older.watchDevice(moved);
    render(shell(4021, 2));
    expect(moved).toHaveBeenCalledTimes(1);
    act(() => older.sayWhoIsIn(5150, at(1)));
    expect(screen.getByText('Page of Rina')).toBeInTheDocument();
    stop();
  });
});

it('hears of a sign-out in another tab when storage is refused', () => {
  refuseStorage();
  render(shell(4021, 1));
  act(() => otherTab().passDevice());
  expect(screen.queryByText('Page of Rina')).not.toBeInTheDocument();
});

it('goes on without the browser’s channel', () => {
  Reflect.deleteProperty(globalThis, 'BroadcastChannel');
  refuseStorage();
  render(shell(4021, 1));
  passDevice();
  expect(holdDevice()).toBe(true);
  expect(screen.getByText('Page of Rina')).toBeInTheDocument();
  Object.assign(globalThis, { BroadcastChannel: Channel });
});
