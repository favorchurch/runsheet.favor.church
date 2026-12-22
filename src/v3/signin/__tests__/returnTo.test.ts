import { REQUEST_PATH_HEADER, loginHref, safeReturnTo, signInHref } from '../returnTo';

describe('safeReturnTo', () => {
  it.each(['/', '/services/42', '/roster?month=2026-12', '/runsheet#now'])('keeps the same-site path %p', (path) => {
    expect(safeReturnTo(path)).toBe(path);
  });

  it.each([
    undefined,
    null,
    '',
    'services',
    'https://evil.example/',
    '//evil.example/x',
    '/\\evil.example',
    '/\\/evil.example',
    '/ok\nSet-Cookie: x',
    '/tab\there',
    '/signin',
    '/signin?returnTo=/x',
    '/signin/again',
  ])('falls back to Home for %p', (value) => {
    expect(safeReturnTo(value)).toBe('/');
  });

  it('does not treat a path that merely starts with "signin" as the sign-in page', () => {
    expect(safeReturnTo('/signing-sheet')).toBe('/signing-sheet');
  });
});

describe('links', () => {
  it('sends the Auth0 login route the encoded, sanitised path', () => {
    expect(loginHref('/services/42?x=1')).toBe('/api/auth/login?returnTo=%2Fservices%2F42%3Fx%3D1');
    expect(loginHref('//evil.example')).toBe('/api/auth/login?returnTo=%2F');
  });

  it('builds the sign-in page link, without a return path for Home', () => {
    expect(signInHref('/roster')).toBe('/signin?returnTo=%2Froster');
    expect(signInHref('/')).toBe('/signin');
    expect(signInHref('https://evil.example')).toBe('/signin');
  });

  it('adds the problem and the fresh sign-in flag only when asked', () => {
    expect(signInHref('/roster', 'denied')).toBe('/signin?returnTo=%2Froster&problem=denied');
    expect(signInHref('//evil.example', 'failed')).toBe('/signin?problem=failed');
    expect(loginHref('/', { fresh: true })).toBe('/api/auth/login?returnTo=%2F&fresh=1');
    expect(loginHref('/', { fresh: false })).toBe('/api/auth/login?returnTo=%2F');
  });

  it('names the request path header in lower case, as Headers stores it', () => {
    expect(REQUEST_PATH_HEADER).toBe(REQUEST_PATH_HEADER.toLowerCase());
  });
});
