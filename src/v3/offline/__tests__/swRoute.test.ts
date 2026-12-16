import packageJson from '../../../../package.json';
import { GET } from '@/app/v3-sw.js/route';

describe('/v3-sw.js route', () => {
  const original = process.env.VERCEL_GIT_COMMIT_SHA;
  afterEach(() => {
    if (original === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = original;
  });

  it('serves the worker as JavaScript that is re-checked on every start', async () => {
    const response = GET();
    expect(response.headers.get('Content-Type')).toContain('javascript');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('Service-Worker-Allowed')).toBe('/');
    const body = await response.text();
    expect(body).toContain('self.addEventListener');
    expect(body).not.toContain('__RELEASE__');
  });

  it('puts the app version and the commit into the cache names', async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = '0123456789abcdef0123';
    const body = await GET().text();
    expect(body).toContain(`const VERSION = "${packageJson.version}-0123456789ab";`);
  });
});
