/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { ESLint } from 'eslint';
import { join } from 'path';

// `next build` lints all of src, test files included, so one error here stops the app's deploy.
describe('the backfill\'s files', () => {
  it('pass the lint rules the build runs', async () => {
    const root = join(__dirname, '../../../../..');
    const results = await new ESLint({ cwd: root }).lintFiles(['src/lib/v3/songs/backfill/*.ts', 'scripts/v3-song-key-backfill.ts']);
    expect(results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.ruleId}`))).toEqual([]);
  }, 120_000);
});
