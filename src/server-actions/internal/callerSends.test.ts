import { describe, expect, it } from '@jest/globals';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as ts from 'typescript';

/** Anything that makes Rock send, or leads to it: the requests themselves and the functions that wrap them. */
const SENDS =
  /\/Communications\/Send|ScheduledPersonSendConfirmation|ScheduledPersonAddConfirmed|ScheduledPersonConfirm|ScheduledPersonDecline|\b(sendConfirmationRequest|confirmAttendance)\b/;

/**
 * The files that may, and the send check each one makes. A new path that sends needs `assertCallerMaySend` (or, to
 * accept an assignment, `assertCallerMayConfirm`) right before its request, then its place here.
 */
const KNOWN: Record<string, RegExp | null> = {
  'server-actions/rockSyncRosterRole.ts': /assertCallerMaySend\(/,
  'server-actions/v3/roster/rosterActions.ts': /assertCallerMaySend\(/,
  'server-actions/v3/roster/leader/write/confirmations.ts': /assertCallerMayConfirm\(/,
  'server-actions/v3/roster/leader/write/sendConfirmation.ts': /assertCallerMaySend\(/,
  // Only the requests. Their two callers, above, check.
  'server-actions/v3/roster/leader/write/rockWrites.ts': null,
  // The words of a refusal on a design screen. Nothing is requested.
  'v3/roster/leader/edit/fixtures.tsx': null,
};

const SRC = join(__dirname, '../..');
const TEST_ONLY = /(^|\/)(__tests__|__fixtures__|fixtures|testing)\/|\.(test|testkit)\.|(^|\/)testRock\.ts$/;

const sources = (): [string, string][] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((path) => relative(SRC, join(SRC, path)))
    // A route folder can be named like a file, so only files are read.
    .filter((path) => /\.(ts|tsx|js)$/.test(path) && !TEST_ONLY.test(path) && statSync(join(SRC, path)).isFile())
    .map((path) => [path, readFileSync(join(SRC, path), 'utf8')]);

const printer = ts.createPrinter({ removeComments: true });
/** Read by the compiler, so that a string that looks like the start of a comment hides nothing after it. */
const withoutComments = (path: string, source: string) =>
  printer.printFile(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));

const outsideTheList = (files: [string, string][]): string[] =>
  files.filter(([path, source]) => !(path in KNOWN) && SENDS.test(withoutComments(path, source))).map(([path]) => path);

describe('every path that makes Rock send', () => {
  it('is one of the known files, and each makes its check', () => {
    const files = sources();
    expect(outsideTheList(files)).toEqual([]);
    for (const [path, check] of Object.entries(KNOWN)) {
      const code = withoutComments(path, files.find(([file]) => file === path)?.[1] ?? '');
      expect([path, SENDS.test(code), check ? check.test(code) : true]).toEqual([path, true, true]);
    }
  });

  it.each([
    "rockPost('/Communications/Send/7', {});",
    "rockPut('/Attendances/ScheduledPersonSendConfirmationEmail', {});",
    "rockPut('/Attendances/ScheduledPersonAddConfirmed', {});",
    "rockPut('/Attendances/ScheduledPersonConfirm', {});",
    "rockPut('/Attendances/ScheduledPersonDecline', {});",
    'await confirmAttendance(1);',
    'await sendConfirmationRequest(1);',
  ])('fails for %s in another file', (source) => {
    expect(outsideTheList([['server-actions/new.ts', source]])).toEqual(['server-actions/new.ts']);
  });

  it('fails for one after a string that looks like the start of a comment', () => {
    const source = "const any = '*/*';\nawait confirmAttendance(1);\n/** doc */";
    expect(outsideTheList([['server-actions/new.ts', source]])).toEqual(['server-actions/new.ts']);
  });

  it('passes over a comment that only names one', () => {
    expect(outsideTheList([['lib/new.ts', '// ScheduledPersonDecline\n/* /Communications/Send */']])).toEqual([]);
  });
});
