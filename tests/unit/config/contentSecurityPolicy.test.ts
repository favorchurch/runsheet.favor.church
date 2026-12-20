type Header = { key: string; value: string };
type HeaderRule = { source: string; headers: Header[] };

async function scriptSrcFor(nodeEnv: string): Promise<string> {
  const env = process.env as Record<string, string | undefined>;
  const previous = env.NODE_ENV;
  env.NODE_ENV = nodeEnv;
  try {
    let config: { headers: () => Promise<HeaderRule[]> } | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      config = require('../../../next.config.js');
    });
    const rules = await config!.headers();
    const csp = rules.flatMap((r) => r.headers).find((h) => h.key === 'Content-Security-Policy');
    const directive = csp!.value.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src '));
    return directive!;
  } finally {
    env.NODE_ENV = previous;
  }
}

describe('Content-Security-Policy script-src', () => {
  it('leaves out unsafe-eval in production', async () => {
    expect(await scriptSrcFor('production')).toBe(
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
    );
  });

  it('keeps unsafe-eval for next dev', async () => {
    expect(await scriptSrcFor('development')).toContain("'unsafe-eval'");
  });
});
