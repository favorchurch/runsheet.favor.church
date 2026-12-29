import { openPath } from '../openPath';

it.each(['/', '/services/42', '/services/42?tab=runsheet&view=Band', '/roster?month=2026-12', '/services?q=100%25', '/services?q=%2F%2Fa%5Cb', '/roster#%25', '/248', '/services?q=a%20%26%20b'])(
  'keeps the page %s of this site',
  (path) => expect(openPath(path)).toBe(path),
);

it.each([
  ['nothing', undefined],
  ['an empty address', ''],
  ['two addresses', ['/roster', '/services']],
  ['a full outside address', 'https://outside.example/x'],
  ['//host', '//outside.example'],
  ['/\\host', '/\\outside.example'],
  ['\\\\host', '\\\\outside.example'],
  ['an encoded outside address', 'https%3A%2F%2Foutside.example'],
  ['an encoded //host', '%2F%2Foutside.example'],
  ['a //host with only its second slash encoded', '/%2Foutside.example'],
  ['the same encoded twice', '/%252Foutside.example'],
  ['an encoded /\\host', '/%5Coutside.example'],
  ['encoded more often than the app does', '/%25252525252Foutside.example'],
  ['a //host behind a step up', '/..//outside.example'],
  ['javascript:', 'javascript:alert(1)'],
  ['an encoded javascript:', 'javascript%3Aalert(1)'],
  ['data:', 'data:text/html,x'],
  ['a line break', '/\n/outside.example'],
  ['an encoded tab', '/%09/outside.example'],
  ['broken encoding', '/services/%E0%A4%A'],
  ['a path with no slash', 'services/42'],
  ['the sign-out address', '/api/auth/logout'],
  ['the sign-out address by another way', '/services/../api/auth/logout'],
  ['this page itself', '/redirect?to=%2Froster'],
  ['the sign-in page', '/signin?returnTo=%2Froster'],
])('opens Home for %s', (_what, to) => expect(openPath(to)).toBe('/'));
