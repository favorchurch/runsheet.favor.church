/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { getDraftDevice, openDraftDevice } from '@/v3/draft/device/store';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { isAppOutdated, reportActionError, resetAppUpdateForTests } from '../appUpdate';
import { AppErrorScreen, PageError } from '../ErrorScreens';
import { NotFoundScreen } from '../StatusScreen';
import { UpdatePrompt } from '../UpdatePrompt';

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
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Runsheet Studio was updated. Save your changes before you reload.'));
    expect(screen.getByRole('status')).not.toHaveTextContent('kept');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('shows when a caller that caught the error reports it', () => {
    render(<UpdatePrompt />);
    act(() => {
      expect(reportActionError(new UnrecognizedActionError('gone'))).toBe(true);
    });
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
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
