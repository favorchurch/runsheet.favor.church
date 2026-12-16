import fs from 'fs';
import path from 'path';

const V3 = path.join(__dirname, '../..');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (rel: string) => strip(fs.readFileSync(path.join(V3, rel), 'utf8'));

/** The CSS this task owns: the shell, sign-in and the Services list (SPEC 14.20 S2, S1). */
const OWNED = ['shell/shell.css', 'signin/signin.css', 'services/services.css', 'shell/fixtures/m01.css'];

const COLOUR = /(?:^|[\s,(])(?:background(?:-color)?|border(?:-[a-z]+)*-color|border-color|color|fill|stroke|outline-color|box-shadow)(?=[\s,;)])/;

describe('no colour is animated in the shell, sign-in or Services CSS (SPEC 14.20 S2)', () => {
  it.each(OWNED)('%s has no colour transition', (rel) => {
    for (const [, value] of read(rel).matchAll(/transition(?:-property)?:\s*([^;]+);/g)) {
      expect(value).not.toMatch(COLOUR);
    }
  });

  it.each(OWNED)('%s has no keyframes that change a colour', (rel) => {
    for (const [, body] of read(rel).matchAll(/@keyframes[^{]+\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) {
      expect(body).not.toMatch(/(?:^|[\s;{])(?:background|color|border|fill|stroke|outline|box-shadow)/);
    }
  });

  it('the matcher catches the transitions that were removed', () => {
    expect('transition: background-color var(--d-fast) var(--ease)').toMatch(COLOUR);
    expect('transition: opacity var(--d-base) var(--ease), color 1s').toMatch(COLOUR);
    expect('transition: transform var(--m-spatial-fast-d) var(--m-spatial-fast)').not.toMatch(COLOUR);
  });
});
