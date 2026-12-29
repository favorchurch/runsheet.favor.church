import { GET } from './route';

const open = (site?: string) => GET(new Request('https://runsheet.favor.church/api/device-clear', { headers: site ? { 'sec-fetch-site': site } : {} }));

describe('GET /api/device-clear', () => {
  it('has the browser delete the storage of this site, then goes on to the sign-out', async () => {
    const res = open('same-origin');
    expect(res.status).toBe(200);
    // Storage only: the session cookie is the sign-out's to end.
    expect(res.headers.get('Clear-Site-Data')).toBe('"storage"');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(await res.text()).toContain('<meta http-equiv="refresh" content="0;url=/api/auth/logout">');
  });

  it.each(['cross-site', 'same-site', 'none'])('deletes nothing for a %s request', (site) => {
    const res = open(site);
    expect(res.status).toBe(403);
    expect(res.headers.get('Clear-Site-Data')).toBeNull();
  });

  it('still signs out a browser that does not say where the request came from', () => {
    expect(open().headers.get('Clear-Site-Data')).toBe('"storage"');
  });
});
