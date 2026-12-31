/**
 * Runs in every test file once Jest is ready (`setupFilesAfterEnv`).
 *
 * `waitFor` and `findBy` give up after 1 second by default. That is a limit in real time: on a busy Mac the
 * screens these tests draw take longer than that, and a different file failed on each full run. A longer wait hides
 * nothing: what never comes still fails, only later. A file that sets its own limit keeps it.
 */
if (typeof document !== 'undefined') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- only files with a screen need it
  const { configure } = require('@testing-library/react') as typeof import('@testing-library/react');
  configure({ asyncUtilTimeout: 10_000 });
}
