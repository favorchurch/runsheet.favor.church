import { KEPT_TAB_BOOT, KEPT_TAB_KEY, KEPT_TAB_MS, dropKeptTab, keepTab } from '../keptTab';

const ORIGIN = 'https://runsheet.example.test';
const store = new Map<string, string>();
const sessionStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
};
const realWindow = (globalThis as { window?: unknown }).window;

beforeAll(() => Object.assign(globalThis, { window: { sessionStorage } }));
afterAll(() => Object.assign(globalThis, { window: realWindow }));
beforeEach(() => store.clear());

/** Opens a page as the browser does: the inline script runs. Returns where it went instead, if anywhere. */
function open(path: string): string | null {
  const url = new URL(path, ORIGIN);
  const replace = jest.fn();
  new Function('location', 'sessionStorage', KEPT_TAB_BOOT)(
    { origin: url.origin, pathname: url.pathname, search: url.search, replace },
    sessionStorage,
  );
  return replace.mock.calls[0]?.[0] ?? null;
}

describe('a tab kept while signing in', () => {
  it('opens once, on the page the sign-in comes back to', () => {
    keepTab('/services/42?view=Band', '/roster');
    expect(open('/services/42?view=Band')).toBe(`${ORIGIN}/roster`);
    expect(open('/services/42?view=Band')).toBeNull();
  });

  it('is the one pressed last', () => {
    keepTab('/', '/roster');
    keepTab('/', '/services');
    expect(open('/')).toBe(`${ORIGIN}/services`);
  });

  it('waits through /signin', () => {
    keepTab('/', '/roster');
    expect(open('/signin?returnTo=%2F')).toBeNull();
    expect(open('/')).toBe(`${ORIGIN}/roster`);
  });

  it('goes nowhere when the page asked for was pressed again, so there is no loop', () => {
    keepTab('/roster', '/roster');
    expect(open('/roster')).toBeNull();
  });

  it('is dropped, not kept for later, when another page opens first', () => {
    keepTab('/', '/roster');
    expect(open('/services/42')).toBeNull();
    expect(open('/')).toBeNull();
  });

  it('follows a legacy link to the service it opens', () => {
    keepTab('/248?view=Band', '/roster');
    expect(open('/services/248?view=Band')).toBe(`${ORIGIN}/roster`);
  });

  it.each([
    ['/248?view=Morning%20Set', '/services/248?view=Morning+Set'],
    ['/248?x', '/services/248?x='],
  ])('knows the page when its query was written anew: %s', (asked, landed) => {
    keepTab(asked, '/roster');
    expect(open(landed)).toBe(`${ORIGIN}/roster`);
  });

  it('is dropped after its time', () => {
    keepTab('/', '/roster');
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + KEPT_TAB_MS);
    expect(open('/')).toBeNull();
    now.mockRestore();
    expect(store.size).toBe(0);
  });

  it('keeps only same-site paths', () => {
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
      keepTab('/services', bad);
      expect(open('/services')).toBe(`${ORIGIN}/`);
    }
  });

  it.each(['//evil.example/', 'https://evil.example/', 'javascript:alert(1)'])('never leaves the site for %s in storage', (to) => {
    store.set(KEPT_TAB_KEY, JSON.stringify({ from: '/', to, at: Date.now() }));
    expect(open('/')).toBeNull();
    expect(store.size).toBe(0);
  });

  it('survives damaged storage, and can be dropped', () => {
    store.set(KEPT_TAB_KEY, '{');
    expect(open('/')).toBeNull();
    keepTab('/', '/roster');
    dropKeptTab();
    expect(open('/')).toBeNull();
  });
});
