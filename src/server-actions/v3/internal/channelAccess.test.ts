import { describe, expect, it } from '@jest/globals';
import { extractActorFromSession } from './channelAccess';

const actor = (assistant?: string) =>
  extractActorFromSession({ personId: 7, contact: { fullName: 'Test Person' }, assistant } as any);

describe('extractActorFromSession', () => {
  it('names the person alone when no assistant is acting', () => {
    expect(actor()).toEqual({ personId: 7, displayName: 'Test Person' });
  });

  it.each([
    ['Helper', 'Test Person (with Helper)'],
    ['  Helper  ', 'Test Person (with Helper)'],
    ['Hel\nper\x00\u{202e}\u{2028}', 'Test Person (with Helper)'],
    ['[Helper] (beta) {x} <y> （z）', 'Test Person (with Helper beta x y z)'],
    ['a'.repeat(41), `Test Person (with ${'a'.repeat(40)})`],
    [`${'a'.repeat(39)}\u{1F600}b`, `Test Person (with ${'a'.repeat(39)}\u{1F600})`],
    [`${'a'.repeat(39)} b`, `Test Person (with ${'a'.repeat(39)})`],
    ['', 'Test Person'],
    ['   ', 'Test Person'],
    [' ()<>\n ', 'Test Person'],
  ])('writes the assistant %j as %j', (assistant, displayName) => {
    expect(actor(assistant)).toEqual({ personId: 7, displayName });
  });
});
