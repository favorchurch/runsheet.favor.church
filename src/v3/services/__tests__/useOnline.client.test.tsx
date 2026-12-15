/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { useOnline } from '../useOnline';

describe('useOnline in the browser', () => {
  let onLine: boolean;

  beforeEach(() => {
    onLine = true;
    jest.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => onLine);
  });

  afterEach(() => jest.restoreAllMocks());

  it('is offline on the first render when the browser is offline', () => {
    onLine = false;
    const seen: boolean[] = [];
    renderHook(() => {
      const value = useOnline();
      seen.push(value);
      return value;
    });
    expect(seen[0]).toBe(false);
  });

  it('hydrates server HTML (online) without a mismatch, then shows offline', async () => {
    onLine = false;
    function Probe() {
      return <span>{useOnline() ? 'online' : 'offline'}</span>;
    }
    const container = document.createElement('div');
    container.innerHTML = '<span>online</span>';
    document.body.appendChild(container);
    const recoverable: unknown[] = [];
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      hydrateRoot(container, <Probe />, { onRecoverableError: (error) => recoverable.push(error) });
    });
    expect(recoverable).toEqual([]);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(container.textContent).toBe('offline');
    container.remove();
  });

  it('follows the online and offline events', () => {
    const { result } = renderHook(() => useOnline());
    expect(result.current).toBe(true);
    act(() => {
      onLine = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(false);
    act(() => {
      onLine = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).toBe(true);
  });

  it('lets the override win over the browser state', () => {
    onLine = false;
    const { result } = renderHook(() => useOnline(true));
    expect(result.current).toBe(true);
  });
});
