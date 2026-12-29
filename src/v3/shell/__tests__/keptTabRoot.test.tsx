import { renderToString } from 'react-dom/server.node';
import { V3Root } from '../V3Root';

jest.mock('@/v3/styles/tokens.css', () => ({}));
jest.mock('@/v3/styles/v3.css', () => ({}));
jest.mock('@/v3/type-controls/type-controls.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/signin/signin.css', () => ({}));
jest.mock('@/v3/recovery/recovery.css', () => ({}));
jest.mock('@/v3/welcome/welcome.css', () => ({}));
jest.mock('@/v3/home/home-day.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/arrival/skeleton/skeleton.css', () => ({}), { virtual: true });
jest.mock('@/v3/styles/fonts', () => ({ v3FontVariables: '' }));

/** The page a sign-in lands on, with /roster pressed while it was under way: where its inline script goes. */
function land(asked: string, landed: string) {
  const script = /<script>([\s\S]*?)<\/script>/.exec(renderToString(<V3Root>page</V3Root>))?.[1] ?? '';
  // The stored form, written out: a sign-in under way during a deploy still finds it.
  const kept = new Map([['runsheet-v3-kept-tab', JSON.stringify({ from: asked, to: '/roster', at: Date.now() })]]);
  const replace = jest.fn();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => kept.delete(key) };
  const { origin, pathname, search } = new URL(landed, 'https://runsheet.example.test');
  new Function('location', 'sessionStorage', script)({ origin, pathname, search, replace }, storage);
  return replace;
}

it.each([
  ['/', '/'],
  // A legacy link's query is written anew on its way to the service.
  ['/248?view=Morning%20Set', '/services/248?view=Morning+Set'],
])('opens the tab kept while signing in from the inline script of every V3 page (%s)', (asked, landed) => {
  expect(land(asked, landed)).toHaveBeenCalledWith('https://runsheet.example.test/roster');
});
