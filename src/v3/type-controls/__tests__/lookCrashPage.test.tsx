/**
 * @jest-environment jsdom
 */
import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import GlobalError from '@/app/global-error';
import NotFound from '@/app/not-found';
import { LOOK_KEY, LOOK_STATE_KEY } from '../look';

jest.mock('@/app/globals.css', () => ({}), { virtual: true });
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: ({ children }: { children: React.ReactNode }) => <div className="v3">{children}</div> }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));

const GREEN = '#18291f';
const CLASSIC = '#141414';
const html = () => document.documentElement;
const bars = () => Array.from(document.querySelectorAll('meta[name="theme-color"]')).map((tag) => tag.getAttribute('content'));
let root: Root | undefined;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A document where no boot script ran, the way React makes the crash page after a server render failure. */
async function crash() {
  document.head.innerHTML = `<meta name="theme-color" content="${GREEN}">`; // the tag Next renders with each page, which React may replace
  root = createRoot(document);
  await act(async () => root!.render(<GlobalError error={Object.assign(new Error('boom'), { digest: 'd1' })} reset={() => undefined} />));
}

beforeEach(() => {
  html().removeAttribute('data-look');
  delete (window as unknown as Record<string, unknown>)[LOOK_STATE_KEY];
  window.localStorage.clear();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  jest.restoreAllMocks();
});

describe('global-error keeps the look when React creates it in the browser (issue 302)', () => {
  it('shows Classic on <html> and on every theme-color tag when Classic is saved', async () => {
    window.localStorage.setItem(LOOK_KEY, 'classic');
    await crash();
    expect(html().getAttribute('data-look')).toBe('classic');
    expect(bars().length).toBeGreaterThanOrEqual(1);
    expect(new Set(bars())).toEqual(new Set([CLASSIC]));
    expect(document.body.textContent).toContain('Something went wrong');
  });

  it('shows Green with no attribute when Green is saved or nothing is', async () => {
    await crash();
    expect(html().hasAttribute('data-look')).toBe(false);
    expect(new Set(bars())).toEqual(new Set([GREEN]));
  });

  it('is Green with storage blocked, and Classic when Classic was picked on the page', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await crash();
    expect(html().hasAttribute('data-look')).toBe(false);
    expect(new Set(bars())).toEqual(new Set([GREEN]));
    await act(async () => root!.unmount());
    (window as unknown as Record<string, string>)[LOOK_STATE_KEY] = 'classic';
    await crash();
    expect(html().getAttribute('data-look')).toBe('classic');
    expect(new Set(bars())).toEqual(new Set([CLASSIC]));
  });
});

describe('not-found restores the look when React creates the page in the browser', () => {
  async function notFound(onLayout?: () => void) {
    document.head.innerHTML = `<meta name="theme-color" content="${GREEN}"><meta name="theme-color" content="${GREEN}">`;
    root = createRoot(document.body);
    function Probe() {
      useLayoutEffect(() => { onLayout?.(); }, []);
      return null;
    }
    await act(async () => root!.render(<><NotFound /><Probe /></>));
  }

  it('restores Classic on the root and every browser bar before layout effects finish', async () => {
    window.localStorage.setItem(LOOK_KEY, 'classic');
    let observed: { look: string | null; bars: (string | null)[] } | undefined;
    await notFound(() => { observed = { look: html().getAttribute('data-look'), bars: bars() }; });
    expect(observed).toEqual({ look: 'classic', bars: [CLASSIC, CLASSIC] });
    expect(html().getAttribute('data-look')).toBe('classic');
    expect(bars()).toEqual([CLASSIC, CLASSIC]);
    expect(document.body.textContent).toContain('Page not found');
    expect(document.querySelector('a[href="/"]')?.textContent).toBe('Go to Home');
  });

  it.each([null, 'green'])('uses Green for saved value %s', async (saved) => {
    if (saved) window.localStorage.setItem(LOOK_KEY, saved);
    await notFound();
    expect(html().hasAttribute('data-look')).toBe(false);
    expect(bars()).toEqual([GREEN, GREEN]);
  });

  it('uses Green when storage is blocked', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    await notFound();
    expect(html().hasAttribute('data-look')).toBe(false);
    expect(bars()).toEqual([GREEN, GREEN]);
  });
});
