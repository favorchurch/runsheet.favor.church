/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { join } from 'path';

interface Result {
  filePath: string;
  messages: Array<{ severity: number; line: number; ruleId: string | null }>;
}
// eslint has no types here.
const { ESLint } = jest.requireActual<{ ESLint: new (options: { cwd: string }) => { lintFiles(patterns: string[]): Promise<Result[]> } }>('eslint');

// `next build` lints all of src, test files included, so one error here stops the app's deploy.
describe('the backfill\'s files', () => {
  it('pass the lint rules the build runs', async () => {
    const root = join(__dirname, '../../../../..');
    const results = await new ESLint({ cwd: root }).lintFiles(['src/lib/v3/songs/backfill/*.ts', 'scripts/v3-song-key-backfill.ts']);
    expect(results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.ruleId}`))).toEqual([]);
  }, 120_000);
});
