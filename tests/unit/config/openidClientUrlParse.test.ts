/**
 * F16: openid-client 5.7.1 (pulled in by @auth0/nextjs-auth0 v3) called url.parse(),
 * which logs DEP0169 on /api/auth/*. patches/openid-client@5.7.1.patch moves the
 * logout URL and discovery URL code to WHATWG URL. These tests fail if the patch
 * stops applying.
 */
import https from 'https';
import url from 'url';
// openid-client is a dependency of @auth0/nextjs-auth0, not a direct one, so tsc has no types for it.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Issuer } = require('openid-client');

describe('openid-client patch (DEP0169)', () => {
  let parseSpy: jest.SpyInstance;
  beforeEach(() => {
    parseSpy = jest.spyOn(url, 'parse');
  });
  afterEach(() => parseSpy.mockRestore());

  it('builds the logout URL without url.parse and keeps the same query', () => {
    const issuer = new Issuer({
      issuer: 'https://tenant.au.auth0.com/',
      end_session_endpoint: 'https://tenant.au.auth0.com/oidc/logout?federated=',
    });
    const client = new issuer.Client({ client_id: 'cid', token_endpoint_auth_method: 'none' });

    const out = client.endSessionUrl({ post_logout_redirect_uri: 'https://app.example/after?x=1&y=a b' });

    expect(parseSpy).not.toHaveBeenCalled();
    expect(out).toBe(
      'https://tenant.au.auth0.com/oidc/logout?federated=&post_logout_redirect_uri=https%3A%2F%2Fapp.example%2Fafter%3Fx%3D1%26y%3Da%20b&client_id=cid',
    );
  });

  it('resolves the discovery URL without url.parse', async () => {
    let requested = '';
    const reqSpy = jest.spyOn(https, 'request').mockImplementation(((target: unknown) => {
      requested = String(target);
      throw new Error('blocked in test');
    }) as unknown as typeof https.request);
    try {
      await expect(Issuer.discover('https://tenant.au.auth0.com')).rejects.toThrow('blocked in test');
    } finally {
      reqSpy.mockRestore();
    }
    expect(parseSpy).not.toHaveBeenCalled();
    expect(requested).toBe('https://tenant.au.auth0.com/.well-known/openid-configuration');
  });

  it('reads callback params from a relative URL, as url.parse did', () => {
    const issuer = new Issuer({ issuer: 'https://tenant.au.auth0.com/' });
    const client = new issuer.Client({ client_id: 'cid', token_endpoint_auth_method: 'none' });

    const params = client.callbackParams('/api/auth/callback?code=abc&state=x%20y');

    expect(parseSpy).not.toHaveBeenCalled();
    expect({ ...params }).toEqual({ code: 'abc', state: 'x y' });
  });

  it('reads callback params from an absolute URL', () => {
    const issuer = new Issuer({ issuer: 'https://tenant.au.auth0.com/' });
    const client = new issuer.Client({ client_id: 'cid', token_endpoint_auth_method: 'none' });

    const params = client.callbackParams('https://runsheet.example/api/auth/callback?code=abc&state=s');

    expect({ ...params }).toEqual({ code: 'abc', state: 's' });
  });
});
