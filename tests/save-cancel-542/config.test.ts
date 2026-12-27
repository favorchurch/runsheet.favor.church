/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { isFixtureGalleryEnabled } from '../../src/v3/fixtures/gallery/guard';

const config = readFileSync(join(__dirname, 'playwright.config.ts'), 'utf8');

/** Next reads an env file only for a name that is not set, so the config has to set these, if only as empty. */
it('keeps a developer env file from turning off the gallery the browser checks open', () => {
  const env: Record<string, string> = { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' };
  const fromFile: Record<string, string> = { VERCEL: '1', VERCEL_ENV: 'development', RSVP_LINK_ENABLED: 'true' };
  for (const [name, value] of Object.entries(fromFile)) env[name] = new RegExp(`\\b${name}: '',`).test(config) ? '' : value;
  expect(isFixtureGalleryEnabled(env)).toBe(true);
  expect(env.RSVP_LINK_ENABLED).toBe('');
});
