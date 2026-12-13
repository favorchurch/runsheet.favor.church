import { describe, expect, it } from '@jest/globals';
import { hasUnfilledKeyRoles } from './keyRoles';

const columns = [{ id: 1, key: 'PLATFORM', name: 'Platform', fieldTypeId: 18 }];
const row = (title: string, platform: string) => ({ id: title, title, order: 1, duration: 0, attributeValues: { PLATFORM: platform } });

describe('hasUnfilledKeyRoles', () => {
  it('flags an empty key role row, including an emptied rich-text cell', () => {
    expect(hasUnfilledKeyRoles({ columns, items: [row('Roster: Service Director', 'Ana'), row('Roster: Music Director', '')] })).toBe(true);
    expect(hasUnfilledKeyRoles({ columns, items: [row('Roster: Music Director', '<p>&nbsp;</p>')] })).toBe(true);
  });

  it('is clear when every key role has a name, or there are none', () => {
    expect(hasUnfilledKeyRoles({ columns, items: [row('Roster: Service Director', '<p>Ana</p>'), row('Welcome', '')] })).toBe(false);
    expect(hasUnfilledKeyRoles({ columns, items: [] })).toBe(false);
  });
});
