/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

/* Jest runs every file under __tests__ as a suite, so a helper kept there fails the run. */

it('holds only suites, and the shared harness stands in __fixtures__', () => {
  const files = fs.readdirSync(__dirname);
  expect(files.filter((name) => !/\.test\.tsx?$/.test(name))).toEqual([]);
  expect(fs.existsSync(path.join(__dirname, '../../__fixtures__/cardsDraft.tsx'))).toBe(true);
});
