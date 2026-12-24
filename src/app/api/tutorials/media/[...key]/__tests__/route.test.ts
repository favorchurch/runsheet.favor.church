import { GET } from '../route';

const mockGate = jest.fn();
const mockSign = jest.fn();
const mockGet = jest.fn();
jest.mock('@/v3/signin/gate', () => ({ resolveV3Gate: () => mockGate() }));
jest.mock('@/lib/v3/tutorials/manifest', () => ({ tutorialKeys: () => new Set(['runsheet/v1/a.mp4', 'runsheet/v1/a.vtt']) }));
jest.mock('@vercel/blob', () => ({
  issueSignedToken: async (options: unknown) => mockSign(options),
  presignUrl: async (_token: unknown, { pathname }: { pathname: string }) => ({ presignedUrl: `https://store.private.blob.vercel-storage.com/${pathname}?sig=1` }),
  get: async (pathname: string) => mockGet(pathname),
}));

const ask = (key: string) => GET(new Request('http://localhost/'), { params: Promise.resolve({ key: key.split('/') }) });
const before = process.env.TUTORIALS_ENABLED;

beforeEach(() => {
  process.env.TUTORIALS_ENABLED = 'true';
  mockGate.mockReset().mockResolvedValue({ state: 'allowed', user: {} });
  mockSign.mockReset().mockResolvedValue({});
  mockGet.mockReset();
});
afterAll(() => {
  if (before === undefined) delete process.env.TUTORIALS_ENABLED;
  else process.env.TUTORIALS_ENABLED = before;
});

describe('GET /api/tutorials/media', () => {
  it.each([['signedOut', 401], ['ineligible', 403], ['failed', 503]])('gives a %s person %i and no link', async (state, status) => {
    mockGate.mockResolvedValue({ state });
    const response = await ask('runsheet/v1/a.mp4');
    expect(response.status).toBe(status);
    expect(response.headers.get('location')).toBeNull();
    expect(mockSign).not.toHaveBeenCalled();
  });

  it('sends an allowed person to a read-only link for that one file, which ends within the hour and is never cached', async () => {
    const response = await ask('runsheet/v1/a.mp4');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toContain('/runsheet/v1/a.mp4?sig=1');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const [options] = mockSign.mock.calls[0];
    expect(options).toMatchObject({ pathname: 'runsheet/v1/a.mp4', operations: ['get'] });
    expect(options.validUntil).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000);
  });

  it('refuses a file the manifest does not name', async () => {
    expect((await ask('calls/v1/secret.mp4')).status).toBe(404);
    expect((await ask('runsheet/v1/../v1/a.mp4')).status).toBe(404);
    expect(mockSign).not.toHaveBeenCalled();
  });

  it('sends captions itself', async () => {
    mockGet.mockResolvedValue({ stream: new Response('WEBVTT').body });
    const response = await ask('runsheet/v1/a.vtt');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/vtt');
    expect(await response.text()).toBe('WEBVTT');
  });

  it('answers 404 to everyone while the flag is off, and 502 when the store does not answer', async () => {
    mockSign.mockRejectedValue(new Error('down'));
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await ask('runsheet/v1/a.mp4')).status).toBe(502);
    quiet.mockRestore();
    process.env.TUTORIALS_ENABLED = 'TRUE';
    expect((await ask('runsheet/v1/a.mp4')).status).toBe(404);
  });
});
