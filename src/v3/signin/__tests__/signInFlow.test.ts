import { shouldAutoStart, signInProblem, type SignInArrival } from '../signInFlow';

const LANDING: SignInArrival = { state: 'signedOut', problem: undefined, signedOut: false, attempted: false };

describe('shouldAutoStart', () => {
  it('starts for a plain signed-out landing', () => {
    expect(shouldAutoStart(LANDING)).toBe(true);
  });

  it.each<[string, Partial<SignInArrival>]>([
    ['the access check failed', { state: 'failed' }],
    ['the person has no access', { state: 'ineligible' }],
    ['a refused sign-in', { problem: 'denied' }],
    ['an empty problem parameter', { problem: '' }],
    ['an unknown problem', { problem: 'whatever' }],
    ['after Sign out', { signedOut: true }],
    ['after an attempt', { attempted: true }],
  ])('does not start when %s', (_name, change) => {
    expect(shouldAutoStart({ ...LANDING, ...change })).toBe(false);
  });
});

describe('signInProblem', () => {
  it.each<[Partial<SignInArrival>, string | undefined]>([
    [{}, undefined],
    [{ problem: 'denied' }, 'denied'],
    [{ problem: 'failed' }, 'failed'],
    [{ problem: 'whatever' }, 'failed'],
    [{ problem: '' }, 'failed'],
    [{ attempted: true }, 'failed'],
    [{ attempted: true, problem: 'denied' }, 'denied'],
    [{ signedOut: true }, undefined],
    [{ signedOut: true, attempted: true }, undefined],
    [{ signedOut: true, problem: 'denied' }, 'denied'],
    [{ signedOut: true, problem: 'failed' }, 'failed'],
  ])('reads %j as %s', (change, problem) => {
    expect(signInProblem({ ...LANDING, ...change })).toBe(problem);
  });
});
