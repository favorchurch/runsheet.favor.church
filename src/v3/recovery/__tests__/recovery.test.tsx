/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { getDraftDevice, openDraftDevice } from '@/v3/draft/device/store';
import { createDraft } from '@/v3/draft/model';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { isAppOutdated, reportActionError, resetAppUpdateForTests } from '../appUpdate';
import { AppErrorScreen, PageError } from '../ErrorScreens';
import { NotFoundScreen } from '../StatusScreen';
import { UpdatePrompt, UpdateToast } from '../UpdatePrompt';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), usePathname: () => '/' }));
jest.mock('@/v3/draft/device/store', () => ({ ...jest.requireActual('@/v3/draft/device/store'), getDraftDevice: jest.fn() }));
const draftDevice = jest.mocked(getDraftDevice);

function rejectUnhandled(reason: unknown) {
  const event = Object.assign(new Event('unhandledrejection'), { reason });
  act(() => {
    window.dispatchEvent(event);
  });
}

beforeEach(() => {
  resetAppUpdateForTests();
  refresh.mockClear();
  draftDevice.mockReset();
  draftDevice.mockImplementation(() => openDraftDevice(createFakeIndexedDb()));
});

describe('reload prompt after a deploy', () => {
  it('shows when an uncaught action fails because the tab is out of date', async () => {
    render(<UpdatePrompt />);
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
    // Next's own error class: an upgrade that renames it must fail here.
    rejectUnhandled(new UnrecognizedActionError('Server Action "abc" was not found on the server.'));
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your unsaved changes are kept. Reload.'));
  });

  it('asks for a Save first where the browser keeps no draft, and promises nothing before it knows', async () => {
    draftDevice.mockImplementation(() => openDraftDevice(createFakeIndexedDb({ refuse: true })));
    render(<UpdatePrompt />);
    expect(draftDevice).not.toHaveBeenCalled();
    rejectUnhandled(new UnrecognizedActionError('gone'));
    expect(screen.getByRole('status')).toHaveTextContent('Runsheet Studio was updated.');
    expect(screen.getByRole('status')).not.toHaveTextContent('kept');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Runsheet Studio was updated. Copy your unsaved changes before you reload.'));
    expect(screen.getByRole('status')).not.toHaveTextContent('kept');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('asks for a Save first while the last write to the device did not work, and says kept once one does', async () => {
    const factory = createFakeIndexedDb();
    const device = await openDraftDevice(factory);
    const write = () => device.save({ personId: 4021, campus: 'MNL' }, createDraft(fixturePlan({ canEdit: true })), 'table');
    draftDevice.mockResolvedValue(device);
    factory.failWrites = true;
    await write();
    render(<UpdatePrompt />);
    rejectUnhandled(new UnrecognizedActionError('gone'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copy your unsaved changes before you reload.'));

    factory.failWrites = false;
    await act(async () => void (await write()));
    expect(screen.getByRole('status')).toHaveTextContent('Your unsaved changes are kept. Reload.');
  });

  it('shows when a caller that caught the error reports it', () => {
    render(<UpdatePrompt />);
    act(() => {
      expect(reportActionError(new UnrecognizedActionError('gone'))).toBe(true);
    });
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('gives its height to the other messages, which stand above it, and takes it back when it goes (issue 806)', () => {
    const observers: Array<() => void> = [];
    const disconnect = jest.fn();
    const had = window.ResizeObserver;
    window.ResizeObserver = class {
      constructor(told: () => void) {
        observers.push(told);
      }
      observe() {}
      unobserve() {}
      disconnect = disconnect;
    } as unknown as typeof ResizeObserver;
    const height = jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(69);
    const view = render(<UpdateToast onReload={jest.fn()} />);
    observers.forEach((told) => told());
    expect(document.documentElement.style.getPropertyValue('--v3-update-h')).toBe('69px');
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue('--v3-update-h')).toBe('');
    height.mockRestore();
    window.ResizeObserver = had;

    const css = fs.readFileSync(path.resolve(__dirname, '../recovery.css'), 'utf8');
    expect(css).toMatch(/\.v3:has\(\.v3-update\) \.v3-toast \{\s*transform: translateY\([^;]*var\(--v3-update-h,/);
    expect(css).toMatch(/\.v3 \.v3-update \.v3-toast\.v3-toast \{\s*transform: none;/);
  });

  it('stays hidden for any other failure', () => {
    render(<UpdatePrompt />);
    rejectUnhandled(new Error('Rock did not respond'));
    rejectUnhandled(undefined);
    expect(isAppOutdated()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
  });
});

describe('page error', () => {
  it('asks the server again on Try again and shows the code to report', () => {
    const reset = jest.fn();
    render(<PageError error={Object.assign(new Error('secret detail'), { digest: '12345' })} reset={reset} />);
    expect(screen.getByRole('alert')).toHaveTextContent('This page could not be loaded.');
    expect(screen.getByText('Error code 12345')).toBeInTheDocument();
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('raises the reload prompt when the page failed because the tab is out of date', () => {
    render(<PageError error={new UnrecognizedActionError('gone')} reset={jest.fn()} />);
    expect(isAppOutdated()).toBe(true);
  });
});

describe('full-page screens', () => {
  it('reloads from the app error screen', () => {
    const onReload = jest.fn();
    render(<AppErrorScreen onReload={onReload} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('links an unknown address back to Home', () => {
    render(<NotFoundScreen />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/');
  });
});
