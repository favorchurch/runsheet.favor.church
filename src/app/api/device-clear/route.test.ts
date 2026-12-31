import * as route from './route';

const URL_HERE = 'https://runsheet.favor.church/api/device-clear';
const post = (headers: Record<string, string>) => route.POST(new Request(URL_HERE, { method: 'POST', headers }));

const expectCleared = (res: Response) => {
  expect(res.status).toBe(204);
  // Storage only: never "cookies", "cache" or "*".
  expect(res.headers.get('Clear-Site-Data')).toBe('"storage"');
  expect(res.headers.get('Cache-Control')).toBe('no-store');
};

const expectRefused = (res: Response) => {
  expect(res.status).toBe(403);
  expect(res.headers.get('Clear-Site-Data')).toBeNull();
};

describe('POST /api/device-clear', () => {
  it('has the browser delete the storage of this site for its own pages', () => {
    expectCleared(post({ 'sec-fetch-site': 'same-origin' }));
  });

  it.each(['cross-site', 'same-site', 'none'])('refuses a %s request, whatever origin it names', (site) => {
    expectRefused(post({ 'sec-fetch-site': site, origin: 'https://runsheet.favor.church' }));
  });

  it('takes the origin of this request when the browser does not say where it came from', () => {
    expectCleared(post({ origin: 'https://runsheet.favor.church' }));
  });

  it.each(['https://elsewhere.example', 'http://runsheet.favor.church', 'null'])('refuses the origin %s', (origin) => {
    expectRefused(post({ origin }));
  });

  it('refuses a request that names no origin and no site', () => {
    expectRefused(post({}));
  });

  // Next answers 405, with none of the headers above, to a method the route does not export.
  it('answers no other method, GET included', () => {
    expect(Object.keys(route)).toEqual(['POST']);
  });
});
