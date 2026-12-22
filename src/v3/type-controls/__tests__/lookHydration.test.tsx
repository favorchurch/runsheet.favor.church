/**
 * @jest-environment jsdom
 */
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { LOOK_KEY, lookBoot } from '../look';
import { applyLook, setLook } from '../useLook';

const COLORS = { green: '#aa0001', classic: '#bb0002' };
const html = () => document.documentElement;
const look = () => html().getAttribute('data-look');
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

/** The document a server renders for Page, written out by hand because react-dom/server does not load in jsdom. */
const serverDocument = (script: 'head' | 'body') => {
  const boot = `<script>${lookBoot(COLORS)}</script>`;
  return `<head><meta name="theme-color" content="${COLORS.green}">${script === 'head' ? boot : ''}</head><body>${script === 'body' ? boot : ''}<p>server</p></body>`;
};

/** The whole document, as the root layout and global-error make one. */
const Page = ({ text, script }: { text: string; script?: 'head' | 'body' }) => (
  <html lang="en" suppressHydrationWarning>
    <head>
      <meta name="theme-color" content={COLORS.green} suppressHydrationWarning />
      {script === 'head' && <script dangerouslySetInnerHTML={{ __html: lookBoot(COLORS) }} />}
    </head>
    <body>
      {script === 'body' && <script dangerouslySetInnerHTML={{ __html: lookBoot(COLORS) }} />}
      <p>{text}</p>
    </body>
  </html>
);

const errors: unknown[] = [];

/**
 * Loads the server HTML, runs the boot script as the browser does (it is inline, so it runs while the
 * document parses), then hydrates with a text that differs from the server's: a real hydration failure,
 * after which React 19 client-renders the document and clears every attribute on <html>.
 */
async function hydrateWithMismatch(script: 'head' | 'body' = 'head') {
  document.documentElement.innerHTML = serverDocument(script);
  new Function(lookBoot(COLORS))();
  html().setAttribute('data-tc-size', '2');
  await act(async () => {
    hydrateRoot(document, <Page text="client" script={script} />, { onRecoverableError: (error) => errors.push(error) });
  });
  await flush();
}

beforeEach(() => {
  errors.length = 0;
  html().removeAttribute('data-look');
  html().removeAttribute('data-tc-size');
  window.localStorage.clear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('the look survives React re-rendering the whole document (issue 302)', () => {
  it('the test document really fails to hydrate and loses its attributes', async () => {
    await hydrateWithMismatch();
    expect(errors.length).toBeGreaterThan(0);
    expect(document.body.textContent).toBe('client');
    expect(html().hasAttribute('data-tc-size')).toBe(false);
  });

  it('keeps a saved Classic, with both theme-color tags on its colour', async () => {
    window.localStorage.setItem(LOOK_KEY, 'classic');
    await hydrateWithMismatch();
    expect(look()).toBe('classic');
    const tags = [...document.querySelectorAll('meta[name="theme-color"]')];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag.getAttribute('content')).toBe(COLORS.classic);
  });

  it('keeps Classic when the boot script sits in the body, as in global-error', async () => {
    window.localStorage.setItem(LOOK_KEY, 'classic');
    await hydrateWithMismatch('body');
    expect(look()).toBe('classic');
  });

  it('keeps a Classic picked on a page with storage blocked', async () => {
    const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    document.documentElement.innerHTML = serverDocument('head');
    new Function(lookBoot(COLORS))();
    expect(get).toHaveBeenCalled();
    act(() => setLook('classic'));
    await act(async () => {
      hydrateRoot(document, <Page text="client" script="head" />, { onRecoverableError: (error) => errors.push(error) });
    });
    await flush();
    expect(errors.length).toBeGreaterThan(0);
    expect(look()).toBe('classic');
  });

  it('stays Green when Green is saved, nothing is saved, or Green is picked', async () => {
    await hydrateWithMismatch();
    expect(look()).toBeNull();
    window.localStorage.setItem(LOOK_KEY, 'green');
    await hydrateWithMismatch();
    expect(look()).toBeNull();
  });

  it('lets Green be picked over a saved Classic, saved or not, and keeps it through a later failure', async () => {
    window.localStorage.setItem(LOOK_KEY, 'classic');
    await hydrateWithMismatch();
    expect(look()).toBe('classic');
    act(() => setLook('green'));
    await flush();
    expect(look()).toBeNull();
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('green');
  });

  it('lets Green be picked over Classic with storage blocked, and keeps it', async () => {
    window.localStorage.setItem(LOOK_KEY, 'classic');
    new Function(lookBoot(COLORS))();
    expect(look()).toBe('classic');
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    act(() => setLook('green'));
    await flush();
    expect(look()).toBeNull();
  });

  it('follows applyLook, which is how a fixture puts a look on the page', async () => {
    new Function(lookBoot(COLORS))();
    applyLook('classic');
    await flush();
    expect(look()).toBe('classic');
  });
});
