import { describe, expect, it } from '@jest/globals';
import { SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS, SignedOutError, isSignedOutError, sessionOrSignedOut } from './signedOut';

describe('signed-out refusals', () => {
  it('reads FORBIDDEN errors as signed out, typed or not', () => {
    expect(isSignedOutError(new SignedOutError())).toBe(true);
    expect(isSignedOutError(new Error('FORBIDDEN'))).toBe(true);
    expect(isSignedOutError(new Error('Rock API error 500'))).toBe(false);
    expect(isSignedOutError('FORBIDDEN')).toBe(false);
  });

  it('keeps the FORBIDDEN message so existing checks still match', () => {
    const error = new SignedOutError();
    expect(error.message).toBe('FORBIDDEN');
    expect(error.status).toBe(403);
    expect(SIGNED_OUT_STATUS).toBe(403);
  });

  it('returns null for a signed-out session and rethrows anything else', async () => {
    await expect(sessionOrSignedOut(async () => { throw new SignedOutError(); })).resolves.toBeNull();
    await expect(sessionOrSignedOut(async () => ({ id: 1 }))).resolves.toEqual({ id: 1 });
    await expect(sessionOrSignedOut(async () => { throw new Error('Rock down'); })).rejects.toThrow('Rock down');
  });

  it('says plainly that the change was not saved and is still on screen', () => {
    expect(SIGNED_OUT_SAVE_MESSAGE).toMatch(/signed out/i);
    expect(SIGNED_OUT_SAVE_MESSAGE).toMatch(/not saved|wasn.t saved/i);
    expect(SIGNED_OUT_SAVE_MESSAGE).not.toMatch(/FORBIDDEN|Unauthorized/);
  });
});
