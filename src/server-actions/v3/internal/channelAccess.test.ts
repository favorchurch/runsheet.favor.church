import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SignedOutError } from '@/lib/signedOut';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { planLoadState } from '@/v3/workspace/heading';
import { extractActorFromSession, requireV3ChannelViewAccess } from './channelAccess';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));

describe('a view check that gets no session', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['the person is signed out', new SignedOutError(), 'Unauthorized: Authentication required.', 'no-access'],
    ['Rock timed out', new DOMException('The operation was aborted due to timeout', 'TimeoutError'), 'Could not verify your access to this runsheet right now. Please try again.', 'error'],
    ['Rock answered with an error', new Error('Rock API error 503: Unauthorized gateway'), 'Could not verify your access to this runsheet right now. Please try again.', 'error'],
  ])('hands out nothing, and calls it a refusal only when that is known: %s', async (_why, error, text, state) => {
    jest.mocked(getRockSession).mockRejectedValue(error);
    expect(await requireV3ChannelViewAccess(2291)).toEqual({ allowed: false, error: text });
    const read = await getServicePlan(2291);
    expect(read).toEqual({ success: false, error: text });
    expect(planLoadState(read as { error: string })).toBe(state);
    expect(rockGet).not.toHaveBeenCalled();
  });
});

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
