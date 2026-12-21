import { peopleCellText, personRoles, pickerLabel, rawPerson, withGuestSwitched, withPerson, withoutPerson } from '../peopleModel';

describe('pickerLabel (G3)', () => {
  it('says Anchor for the Rock column "Anchor / Preacher", and keeps every other label', () => {
    expect(pickerLabel('Anchor / Preacher')).toBe('Anchor');
    expect(pickerLabel('Host')).toBe('Host');
    expect(pickerLabel('  ')).toBe('People');
  });
  it('lists one role per person column with the Timeline label', () => {
    expect(personRoles({ people: [{ key: 'PLATFORM', label: 'Anchor / Preacher', names: [] }, { key: 'HOST', label: 'Host', names: [] }] })).toEqual([
      { key: 'PLATFORM', label: 'Anchor' },
      { key: 'HOST', label: 'Host' },
    ]);
  });
});

describe('peopleCellText', () => {
  it('names everyone once, in column order, guests marked', () => {
    expect(peopleCellText(['Mara Santos, Liza Ramos (guest)', 'Liza Ramos (guest), Hannah Lim'])).toBe('Mara Santos, Liza Ramos (guest), Hannah Lim');
    expect(peopleCellText(['', ''])).toBe('');
  });
});

describe('withPerson', () => {
  it('adds to the end', () => {
    expect(withPerson('Mara Santos', 'Paolo Reyes')).toBe('Mara Santos, Paolo Reyes');
    expect(withPerson('', 'Paolo Reyes')).toBe('Paolo Reyes');
  });
  it('skips the same name, any case, as a person or a guest', () => {
    expect(withPerson('Mara Santos', 'mara santos')).toBeNull();
    expect(withPerson('Mara Santos (guest)', 'Mara Santos')).toBeNull();
    expect(withPerson('Mara Santos', 'Mara Santos (guest)')).toBeNull();
  });
  it('skips an empty name', () => {
    expect(withPerson('Mara Santos', '  ')).toBeNull();
  });
});

describe('chips', () => {
  it('removes one by position', () => {
    expect(withoutPerson('A, B, C', 1)).toBe('A, C');
  });
  it('switches one between person and guest', () => {
    expect(withGuestSwitched('A, B', 1)).toBe('A, B (guest)');
    expect(withGuestSwitched('A, B (guest)', 1)).toBe('A, B');
  });
  it('stores a picked person by name and a typed one as a guest', () => {
    expect(rawPerson('p:4', 'Liza Ramos')).toBe('Liza Ramos');
    expect(rawPerson('guest:Zed Quill', 'Add “Zed Quill” as a guest')).toBe('Zed Quill (guest)');
  });
});
