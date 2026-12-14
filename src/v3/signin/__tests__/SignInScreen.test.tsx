/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { getTabbable } from '@/v3/ui';
import { SignInScreen } from '../SignInScreen';

const assign = jest.fn();
const reload = jest.fn();
const realLocation = window.location;

beforeAll(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, assign, reload },
  });
});
afterAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
});

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}

beforeEach(() => {
  assign.mockReset();
  reload.mockReset();
  setOnline(true);
});

describe('SignInScreen', () => {
  it('shows the Runsheet Studio lockup, one h1, a main landmark and the skip link first', () => {
    const { container } = render(<SignInScreen state="signedOut" />);
    expect(screen.getByRole('img', { name: 'Runsheet Studio' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(getTabbable(container)[0]).toHaveTextContent('Skip to content');
  });

  it('signed out: one action that opens Auth0 with the return path, then reads "Opening sign-in"', () => {
    render(<SignInScreen state="signedOut" returnTo="/services/42" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Sign in with Rock' });
    expect(screen.getAllByRole('button')).toHaveLength(1);

    fireEvent.click(button);
    expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2Fservices%2F42');
    expect(button).toHaveTextContent('Opening sign-in');
    expect(button).toHaveAttribute('aria-busy', 'true');

    fireEvent.click(button);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('unlocks the busy button when Back restores the page from the cache, and only then', () => {
    render(<SignInScreen state="signedOut" />);
    const button = screen.getByRole('button', { name: 'Sign in with Rock' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-busy', 'true');

    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    });
    expect(button).toHaveAttribute('aria-busy', 'true');

    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    expect(button).not.toHaveAttribute('aria-busy');
    expect(button).toHaveTextContent('Sign in with Rock');
  });

  it('never sends Auth0 an off-site return path', () => {
    render(<SignInScreen state="signedOut" returnTo="//evil.example" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Rock' }));
    expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2F');
  });

  it('offline: says so and disables the action, and recovers when the connection returns', () => {
    setOnline(false);
    render(<SignInScreen state="signedOut" />);
    expect(screen.getByRole('status')).toHaveTextContent('You are offline. Signing in needs a connection.');
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeDisabled();

    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeEnabled();
  });

  it('access check failed: names the account, retries in place, and offers Sign out', () => {
    render(<SignInScreen state="failed" email="bea@example.test" />);
    expect(screen.getByRole('heading', { level: 1, name: 'We could not check your access' })).toBeInTheDocument();
    expect(screen.getByText('bea@example.test')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/api/auth/logout');
    expect(screen.queryByRole('button', { name: 'Sign in with Rock' })).toBeNull();
  });

  it('no access: explains why and offers a different email, with no retry', () => {
    render(<SignInScreen state="ineligible" email="jun@example.test" />);
    expect(screen.getByRole('heading', { level: 1, name: 'This account has no Runsheet Studio access' })).toBeInTheDocument();
    expect(screen.getByText(/^Runsheet Studio is for people on a Favor Church ministry team\./)).toBeInTheDocument();
    expect(screen.getByText('jun@example.test')).toBeInTheDocument();
    expect(screen.getByText(/ask your team leader/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in with a different email' })).toHaveAttribute(
      'href',
      '/api/auth/logout',
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('leaves out the "Signed in as" line when the email is unknown', () => {
    render(<SignInScreen state="failed" />);
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });
});
