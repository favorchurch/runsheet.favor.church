import { colourKey } from '../BulkFormatBar';

describe('colourKey', () => {
  it('reads hex and rgb() the same, and none as null', () => {
    expect(colourKey('#DC2626')).toBe('#dc2626');
    expect(colourKey('rgb(220, 38, 38)')).toBe('#dc2626');
    expect(colourKey('rgba(254, 240, 138, 1)')).toBe('#fef08a');
    expect(colourKey(null)).toBeNull();
    expect(colourKey('')).toBeNull();
  });
});
