import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..', '..', '..');

describe('jest.slow-suites.json', () => {
  const suites: string[] = JSON.parse(fs.readFileSync(path.join(root, 'jest.slow-suites.json'), 'utf8'));

  it('lists only test files that exist', () => {
    expect(suites.length).toBeGreaterThan(0);
    for (const suite of suites) {
      expect(fs.existsSync(path.join(root, suite))).toBe(true);
    }
  });

  it('is what pnpm test runs through the gate script', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.scripts.test).toBe('node scripts/jest-gate.mjs');
  });
});
