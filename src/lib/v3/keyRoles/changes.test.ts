import { describe, expect, it } from '@jest/globals';
import { applyKeyRoleChange, isPastService } from './changes';

describe('applyKeyRoleChange', () => {
  it('adds one person after the people already on the role', () => {
    expect(applyKeyRoleChange([10, 20], 'add', 30)).toEqual({ personIds: [10, 20, 30], unchanged: false });
  });

  it('removes only that person', () => {
    expect(applyKeyRoleChange([10, 20, 30], 'remove', 20)).toEqual({ personIds: [10, 30], unchanged: false });
  });

  it('reports an add that is already true, and a remove of someone not on the role, as unchanged', () => {
    expect(applyKeyRoleChange([10], 'add', 10)).toEqual({ personIds: [10], unchanged: true });
    expect(applyKeyRoleChange([10], 'remove', 99)).toEqual({ personIds: [10], unchanged: true });
  });

  it('does not mutate its input', () => {
    const current = [10];
    applyKeyRoleChange(current, 'add', 20);
    expect(current).toEqual([10]);
  });
});

describe('isPastService', () => {
  const now = new Date(2026, 11, 22, 15, 0, 0);

  it('is past for an earlier date and not for today or later', () => {
    expect(isPastService('MNL Crowne // December 21, 2026 // 3PM', now)).toBe(true);
    expect(isPastService('MNL Crowne // December 22, 2026 // 9AM', now)).toBe(false);
    expect(isPastService('MNL Crowne // December 27, 2026 // 3PM', now)).toBe(false);
  });

  it('is not past when the title carries no date', () => {
    expect(isPastService('Some channel', now)).toBe(false);
  });
});
