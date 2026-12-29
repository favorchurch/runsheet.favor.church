import { renderToString } from 'react-dom/server.node';
import { KEPT_TAB_KEY } from '@/v3/signin/keptTab';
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
jest.mock('@/v3/arrival/skeleton/skeleton.css', () => ({}));
jest.mock('@/v3/styles/fonts', () => ({ v3FontVariables: '' }));

it('opens the tab kept while signing in from the inline script of every V3 page', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(renderToString(<V3Root>page</V3Root>))?.[1] ?? '';
  const kept = new Map([[KEPT_TAB_KEY, JSON.stringify({ from: '/', to: '/roster', at: Date.now() })]]);
  const replace = jest.fn();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => kept.delete(key) };
  new Function('location', 'sessionStorage', script)({ origin: 'https://runsheet.example.test', pathname: '/', search: '', replace }, storage);
  expect(replace).toHaveBeenCalledWith('https://runsheet.example.test/roster');
});
