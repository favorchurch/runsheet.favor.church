/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import FixtureRenderPage from '@/app/dev/v3/[render]/page';
import { isFixtureGalleryEnabled } from '../guard';
import { fixtureRegistry } from '../../registry';

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

const ENV_KEYS = ['V3_FIXTURE_GALLERY', 'VERCEL', 'VERCEL_ENV', 'NODE_ENV'] as const;
const saved: Record<string, string | undefined> = {};
const env = process.env as Record<string, string | undefined>;

function setEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string>>) {
  for (const key of ENV_KEYS) delete env[key];
  Object.assign(env, { NODE_ENV: 'development', ...values });
}

const renderPage = (render: string) => FixtureRenderPage({ params: Promise.resolve({ render }) });

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = env[key];
});
afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete env[key];
    else env[key] = saved[key];
  }
});

describe('isFixtureGalleryEnabled', () => {
  it.each([
    [{ V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' }, true],
    [{ V3_FIXTURE_GALLERY: '1', NODE_ENV: 'test' }, true],
    [{ NODE_ENV: 'development' }, false],
    [{ V3_FIXTURE_GALLERY: 'true', NODE_ENV: 'development' }, false],
    [{ V3_FIXTURE_GALLERY: '0', NODE_ENV: 'development' }, false],
    [{ V3_FIXTURE_GALLERY: '1', NODE_ENV: 'production' }, false],
    [{ V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development', VERCEL: '1' }, false],
    [{ V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development', VERCEL_ENV: 'preview' }, false],
  ])('%j -> %s', (values, expected) => {
    expect(isFixtureGalleryEnabled(values)).toBe(expected);
  });
});

describe('/dev/v3/[render]', () => {
  it('returns notFound() when the flag is unset', async () => {
    setEnv({});
    await expect(renderPage('D16')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('returns notFound() on a production or Vercel build even with the flag on', async () => {
    setEnv({ V3_FIXTURE_GALLERY: '1', NODE_ENV: 'production' });
    await expect(renderPage('D16')).rejects.toThrow('NEXT_NOT_FOUND');
    setEnv({ V3_FIXTURE_GALLERY: '1', VERCEL: '1' });
    await expect(renderPage('D16')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('returns notFound() for an unknown render id, including inherited object keys', async () => {
    setEnv({ V3_FIXTURE_GALLERY: '1' });
    for (const id of ['Z99', 'constructor', '__proto__', 'toString']) {
      await expect(renderPage(id)).rejects.toThrow('NEXT_NOT_FOUND');
    }
  });

  it('renders the registered fixture when enabled', async () => {
    setEnv({ V3_FIXTURE_GALLERY: '1' });
    const element = (await renderPage('D16')) as { type: unknown };
    expect(element.type).toBe(fixtureRegistry.D16);
  });
});

describe('D16 fixture', () => {
  it('renders the service workspace from fixtures with keyboard focus on the second activity', () => {
    const D16 = fixtureRegistry.D16;
    render(<D16 />);
    expect(screen.getByRole('heading', { level: 1, name: 'Sunday Service · 9:00 AM' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Services' })).toHaveAttribute('aria-current', 'page');
    const focused = document.activeElement as HTMLElement;
    expect(focused).toHaveAttribute('aria-expanded', 'false');
    expect(focused).toHaveTextContent('All-In Huddle');
  });
});

describe('gallery isolation', () => {
  const ROOT = path.resolve(__dirname, '../../../../..');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(full);
      return /\.(tsx?|jsx?)$/.test(entry.name) ? [full] : [];
    });
  const files = [...walk(path.join(ROOT, 'src/v3/fixtures')), ...walk(path.join(ROOT, 'src/app/dev')), ...walk(path.join(ROOT, 'src/v3/ui'))];

  it.each(files.map((file) => [path.relative(ROOT, file)]))('%s imports no server actions, Rock or Auth0 code', (rel) => {
    const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
    expect(imports.filter((spec) => /server-actions|rock|auth0|@\/lib\//i.test(spec))).toEqual([]);
    expect(source).not.toMatch(/['"]use server['"]/);
    expect(source).not.toMatch(/\bfetch\(/);
  });
});
