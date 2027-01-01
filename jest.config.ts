/**
 * For a detailed explanation regarding each configuration property, visit:
 * https://jestjs.io/docs/configuration
 */

import fs from 'fs';
import path from 'path';
import type { Config } from 'jest';
import { resolveMaxWorkers, resolveVerbose } from './jest.workers';

// @react-pdf/hyphenate is a transitive dep that sits next to @react-pdf/textkit in node_modules
// (pnpm or hoisted), and its `exports` map has no CJS condition, so point at its lib files directly.
const hyphenateDir = path.join(
  path.dirname(
    require.resolve('@react-pdf/textkit/package.json', {
      paths: [path.dirname(require.resolve('@react-pdf/renderer/package.json'))],
    }),
  ),
  '..',
  'hyphenate',
);

// Set by scripts/jest-gate.mjs, which runs these suites afterwards on their own with one worker.
const slowSuites: string[] =
  process.env.JEST_SKIP_SLOW_SUITES === '1'
    ? JSON.parse(fs.readFileSync(path.join(__dirname, 'jest.slow-suites.json'), 'utf8'))
    : [];

const config: Config = {
  maxWorkers: resolveMaxWorkers(),
  // Real time, so it has to hold on a busy Mac: one test draws the whole workspace 40 times and takes 23 s nearly alone.
  testTimeout: 120_000,
  collectCoverage: false,
  moduleFileExtensions: [
    'js',
    'mjs',
    'cjs',
    'jsx',
    'ts',
    'tsx',
    'json',
    'node'
  ],
  moduleNameMapper: {
    '\\.(svg|png|jpe?g|gif|webp|avif|ico|bmp)$': '<rootDir>/tests/mocks/fileMock.ts',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^server-only$': '<rootDir>/tests/mocks/server-only.ts',
    '^react-server-dom-webpack/client$': '<rootDir>/tests/mocks/flight-client.ts',
    '^@react-pdf/hyphenate/(.*)$': `${hyphenateDir}/lib/$1.js`,
  },
  preset: 'ts-jest',
  watchman: false,
  testEnvironment: 'jest-environment-node',
  setupFiles: ['<rootDir>/tests/setup.ts'],
  setupFilesAfterEnv: ['<rootDir>/tests/setupAfterEnv.ts'],
  // tests/bulk-r7 holds the Playwright specs of the Bulk edit design acceptance (pnpm exec playwright test -c
  // tests/bulk-r7/playwright.config.ts), tests/apply-308 those of the apply line, tests/bulk-foot those of the Bulk edit bar
  // (issue 502), and tests/welcome-521 those of the one-time welcome. Jest's default match would collect them. The negated pattern also holds when a
  // command line gives its own --testPathIgnorePatterns, as `pnpm test:unit` does, which replaces the list below.
  testMatch: ['**/__tests__/**/*.[jt]s?(x)', '**/?(*.)+(spec|test).[jt]s?(x)', '!**/tests/bulk-r7/**', '!**/tests/apply-308/**', '!**/tests/bulk-foot/**', '!**/tests/welcome-521/**'],
  testPathIgnorePatterns: [
    '<rootDir>/.claude/',
    '<rootDir>/.worktrees/',
    '<rootDir>/tests/bulk-r7/',
    '<rootDir>/tests/apply-308/',
    '<rootDir>/tests/bulk-foot/',
    '<rootDir>/tests/welcome-521/',
    ...slowSuites.map((suite) => `<rootDir>/${suite}`),
  ],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: 'tsconfig.jest.json'
    }],
    '^.+\\.jsx?$': '<rootDir>/src/lib/runsheetExport/jestJsTransform.cjs',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(?:.*[\\/])?(@react-pdf|color-string|color-name|yoga-layout|jose|@auth0/nextjs-auth0|lodash-es)[\\/])',
    '\\.pnp\\.[^\\/]+$'
  ],
  verbose: resolveVerbose(),
};

export default config;
