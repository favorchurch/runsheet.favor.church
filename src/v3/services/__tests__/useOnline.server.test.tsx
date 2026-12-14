/**
 * @jest-environment node
 */
import { renderToString } from 'react-dom/server';
import { useOnline } from '../useOnline';

function Probe() {
  return <span>{useOnline() ? 'online' : 'offline'}</span>;
}

describe('useOnline on the server', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete (globalThis as { navigator?: unknown }).navigator;
  });

  it('starts online when a global navigator exists without onLine (Node 21+)', () => {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true, writable: true });
    expect(typeof window).toBe('undefined');
    expect('onLine' in globalThis.navigator).toBe(false);
    expect(renderToString(<Probe />)).toBe('<span>online</span>');
  });
});
