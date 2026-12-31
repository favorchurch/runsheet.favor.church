import { describe, expect, it } from '@jest/globals';
import { PREACHER_NOTES_ATTRIBUTE_GUID, PREACHER_NOTES_ATTRIBUTE_KEY } from '@/lib/preacherNotes';
import {
  buildChangeSummary,
  entriesForReader,
  isRestrictedPreacherNoteField,
  PREACHER_NOTES_CHANGE_SUMMARY,
  sanitizeChangeEntry,
  sanitizeSnapshotForStorage,
  sanitizeSnapshotSummary,
  sanitizeSnapshotWithRedactions,
  snapshotForViewer,
} from './redaction';
import type { V3ChangeLogEntry } from './types';

describe('V3 store preacher-note redaction and summaries', () => {
  it('recognizes all preacher-note field key variants and attribute GUID', () => {
    expect(isRestrictedPreacherNoteField(PREACHER_NOTES_ATTRIBUTE_KEY)).toBe(true);
    expect(isRestrictedPreacherNoteField(PREACHER_NOTES_ATTRIBUTE_GUID)).toBe(true);
    expect(isRestrictedPreacherNoteField('preacher_notes')).toBe(true);
    expect(isRestrictedPreacherNoteField('preacher-notes')).toBe(true);
    expect(isRestrictedPreacherNoteField('Preacher Notes')).toBe(true);
    expect(isRestrictedPreacherNoteField('PREACHER_NOTE_FILE')).toBe(true);

    expect(isRestrictedPreacherNoteField('Title')).toBe(false);
    expect(isRestrictedPreacherNoteField('Notes')).toBe(false);
    expect(isRestrictedPreacherNoteField('Preacher')).toBe(false);
    expect(isRestrictedPreacherNoteField('')).toBe(false);
    expect(isRestrictedPreacherNoteField(null)).toBe(false);
  });

  it('redacts beforeValue, afterValue, and custom summary for restricted preacher-note fields', () => {
    const sanitized = sanitizeChangeEntry({
      itemId: null,
      fieldKey: 'PreacherNotes',
      beforeValue: JSON.stringify([{ name: 'Secret Sermon.pdf', path: 'BinaryFile/abc-123' }]),
      afterValue: JSON.stringify([{ name: 'Updated Sermon.pdf', path: 'BinaryFile/def-456' }]),
      summary: 'Uploaded Updated Sermon.pdf to BinaryFile/def-456',
    });

    expect(sanitized).toEqual({
      itemId: null,
      fieldKey: 'PreacherNotes',
      beforeValue: null,
      afterValue: null,
      summary: PREACHER_NOTES_CHANGE_SUMMARY,
    });
    expect(sanitized.summary).toBe('Preacher notes changed');
  });

  it('redacts a long field key whose restricted marker sits past the 120-character truncation point', () => {
    const fieldKey = `${'a'.repeat(130)}PreacherNotes`;
    const sanitized = sanitizeChangeEntry({
      itemId: 7,
      fieldKey,
      beforeValue: 'Secret Sermon.pdf',
      afterValue: 'Updated Sermon.pdf',
      summary: 'Uploaded Updated Sermon.pdf',
    });

    expect(sanitized).toEqual({
      itemId: 7,
      fieldKey: 'PreacherNotes',
      beforeValue: null,
      afterValue: null,
      summary: PREACHER_NOTES_CHANGE_SUMMARY,
    });
  });

  it('redacts when truncation leaves a key that matches the preacher-notes GUID exactly', () => {
    const fieldKey = `${'-'.repeat(84)}${PREACHER_NOTES_ATTRIBUTE_GUID}X`;
    const sanitized = sanitizeChangeEntry({
      itemId: 1,
      fieldKey,
      beforeValue: 'Secret.pdf',
      afterValue: 'New.pdf',
    });
    expect(sanitized.beforeValue).toBeNull();
    expect(sanitized.afterValue).toBeNull();
    expect(sanitized.summary).toBe(PREACHER_NOTES_CHANGE_SUMMARY);
  });

  it('redacts long keys with the marker straddling the cut or after leading whitespace', () => {
    for (const fieldKey of [`${'a'.repeat(115)}PreacherNotes`, `   ${'a'.repeat(130)}PreacherNotes`]) {
      const sanitized = sanitizeChangeEntry({ itemId: 1, fieldKey, beforeValue: 'x', afterValue: 'y' });
      expect(sanitized.beforeValue).toBeNull();
      expect(sanitized.afterValue).toBeNull();
      expect(sanitized.summary).toBe(PREACHER_NOTES_CHANGE_SUMMARY);
      expect(sanitized.fieldKey).toBe('PreacherNotes');
    }
  });

  it('keeps values for an ordinary long key and cuts it to 120 characters', () => {
    const sanitized = sanitizeChangeEntry({ itemId: 1, fieldKey: 'a'.repeat(200), beforeValue: 'x', afterValue: 'y' });
    expect(sanitized).toMatchObject({ fieldKey: 'a'.repeat(120), beforeValue: 'x', afterValue: 'y' });
  });

  it('preserves values and builds human summaries for non-restricted fields', () => {
    const created = sanitizeChangeEntry({
      itemId: 101,
      fieldKey: 'Title',
      beforeValue: null,
      afterValue: 'Opening Worship',
    });
    expect(created).toEqual({
      itemId: 101,
      fieldKey: 'Title',
      beforeValue: null,
      afterValue: 'Opening Worship',
      summary: 'Set Title to "Opening Worship"',
    });

    const cleared = sanitizeChangeEntry({
      itemId: 101,
      fieldKey: 'WorshipLeader',
      beforeValue: 'Jane Doe',
      afterValue: '',
      itemLabel: 'Opening Worship',
    });
    expect(cleared.summary).toBe('Cleared Worship Leader on "Opening Worship"');

    const updated = buildChangeSummary({
      fieldKey: 'Duration',
      beforeValue: '5',
      afterValue: '8',
    });
    expect(updated).toBe('Updated Duration');

    const explicit = buildChangeSummary({
      fieldKey: 'Duration',
      beforeValue: '5',
      afterValue: '8',
      summary: 'Extended worship to 8 minutes',
    });
    expect(explicit).toBe('Extended worship to 8 minutes');
  });

  it('matches snapshot metadata property names case-insensitively, including PascalCase and nested Attribute', () => {
    const clean = sanitizeSnapshotForStorage({
      list: [
        { AttributeKey: 'PreacherNotes', Value: 's1' },
        { KEY: 'preacher_notes', Value: 's2' },
        { attribute_guid: PREACHER_NOTES_ATTRIBUTE_GUID, Value: 's3' },
        { Attribute: { Guid: PREACHER_NOTES_ATTRIBUTE_GUID }, Value: 's4' },
        { AttributeKey: 'Title', Value: 'kept' },
      ],
      single: { FieldKey: 'PreacherNotes', Value: 's5' },
    });
    expect(clean).toEqual({ list: [{ AttributeKey: 'Title', Value: 'kept' }] });
  });

  it('keeps siblings of a restricted entry in keyed dictionaries and wrapper objects', () => {
    const clean = sanitizeSnapshotForStorage({
      AttributeValues: {
        '55': { AttributeKey: 'PreacherNotes', Value: 's' },
        '56': { AttributeKey: 'Title', Value: 'kept' },
      },
      layout: { notesColumn: { key: 'preacherNotes' }, other: { key: 'Title' } },
      meta: { Key: 'Title' },
    });
    expect(clean).toEqual({
      AttributeValues: { '56': { AttributeKey: 'Title', Value: 'kept' } },
      layout: { other: { key: 'Title' } },
      meta: { Key: 'Title' },
    });
  });

  it('empties a snapshot whose root is itself a restricted attribute record', () => {
    expect(sanitizeSnapshotForStorage({ AttributeKey: 'PreacherNotes', Value: 'secret' })).toEqual({});
  });

  it('reports whether restricted content was removed so any caller summary is dropped', () => {
    const redactedResult = sanitizeSnapshotWithRedactions({
      title: 'MNL',
      PreacherNotes: JSON.stringify([{ name: 'Secret Sermon Advent Outline.pdf' }]),
    });
    expect(redactedResult).toEqual({ snapshot: { title: 'MNL' }, redacted: true });
    expect(sanitizeSnapshotWithRedactions({ AttributeKey: 'PreacherNotes', Value: 's' })).toEqual({
      snapshot: {},
      redacted: true,
    });
    expect(sanitizeSnapshotWithRedactions({ title: 'MNL' })).toEqual({ snapshot: { title: 'MNL' }, redacted: false });
    // A partial quote of the removed note must not survive.
    expect(sanitizeSnapshotSummary('Attached Secret Sermon Advent Outline', [{ fieldKey: 'Title' }], true)).toBeNull();
    expect(sanitizeSnapshotSummary('Renamed opening', [{ fieldKey: 'Title' }], false)).toBe('Renamed opening');
  });

  it('replaces snapshot summaries when any change touches preacher notes', () => {
    expect(sanitizeSnapshotSummary('secret text', [{ fieldKey: 'Title' }, { fieldKey: 'PreacherNotes' }])).toBe(
      PREACHER_NOTES_CHANGE_SUMMARY,
    );
    expect(sanitizeSnapshotSummary('secret', [{ fieldKey: `${'a'.repeat(130)}PreacherNotes` }])).toBe(
      PREACHER_NOTES_CHANGE_SUMMARY,
    );
    expect(sanitizeSnapshotSummary('  ok  ', [{ fieldKey: 'Title' }])).toBe('ok');
    expect(sanitizeSnapshotSummary('   ', [{ fieldKey: 'Title' }])).toBeNull();
    expect(sanitizeSnapshotSummary(null, [{ fieldKey: 'Title' }])).toBeNull();
    expect(sanitizeSnapshotSummary('x'.repeat(600), [{ fieldKey: 'Title' }])).toHaveLength(500);
  });

  it('recursively strips restricted preacher-note keys from version snapshots', () => {
    const rawSnapshot = {
      title: 'MNL Service // Oct 11, 2026 // 10AM',
      PreacherNotes: [{ name: 'Confidential.pdf', path: 'BinaryFile/11111111-1111-1111-1111-111111111111' }],
      items: [
        {
          id: 50,
          title: 'Message',
          preacher_notes: 'do not persist',
          attributes: [
            { key: 'Speaker', value: 'Pastor Rico' },
            { key: 'PreacherNotes', value: 'secret-guid' },
          ],
        },
      ],
    };

    const clean = sanitizeSnapshotForStorage(rawSnapshot);
    expect(clean).toEqual({
      title: 'MNL Service // Oct 11, 2026 // 10AM',
      items: [
        {
          id: 50,
          title: 'Message',
          attributes: [{ key: 'Speaker', value: 'Pastor Rico' }],
        },
      ],
    });
    expect(JSON.stringify(clean)).not.toContain('Confidential');
    expect(JSON.stringify(clean)).not.toContain('secret-guid');
    expect(JSON.stringify(clean)).not.toContain('do not persist');
  });

  it('keeps an object or list that sits in two places in both, and still ends a cycle (issue 535)', () => {
    const timing = { endsAt: 555 };
    const people = ['Jo'];
    const loop: Record<string, unknown> = { name: 'loop' };
    loop.self = loop;
    expect(sanitizeSnapshotForStorage({ rows: [{ timing, people }, { timing, people }], loop })).toEqual({
      rows: [{ timing: { endsAt: 555 }, people: ['Jo'] }, { timing: { endsAt: 555 }, people: ['Jo'] }],
      loop: { name: 'loop', self: null },
    });
  });

  it('strips restricted entries matched by fieldKey, attributeKey, guid, or attributeGuid even when key is present, and preserves Date values and circular objects safely', () => {
    const circular: Record<string, unknown> = {
      updatedAt: new Date('2026-10-11T00:00:00.000Z'),
      attributes: [
        { key: 'attr-1', fieldKey: 'PreacherNotes', value: 'Secret1.pdf' },
        { guid: PREACHER_NOTES_ATTRIBUTE_GUID, value: 'Secret2.pdf' },
        { attributeKey: 'preacher_notes', value: 'Secret3.pdf' },
        { attributeGuid: PREACHER_NOTES_ATTRIBUTE_GUID, value: 'Secret4.pdf' },
        { key: 'Speaker', value: 'Pastor Rico' },
      ],
    };
    circular.self = circular;

    const clean = sanitizeSnapshotForStorage(circular);
    expect(clean).toEqual({
      updatedAt: '2026-10-11T00:00:00.000Z',
      attributes: [{ key: 'Speaker', value: 'Pastor Rico' }],
      self: null,
    });
    expect(JSON.stringify(clean)).not.toContain('Secret');
  });
});

describe('entriesForReader (issue 497)', () => {
  const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const OTHER = '7C9E6679-7425-40DE-944B-E07FC1F90AE7';
  const entry = (beforeValue: string | null, afterValue: string | null) =>
    ({ ...sanitizeChangeEntry({ itemId: 1, fieldKey: 'PLATFORM', itemLabel: 'Welcome', beforeValue, afterValue }) }) as V3ChangeLogEntry;

  it('gives a viewer no raw person key, and leaves every other value as it is', () => {
    const entries = [entry(KEY, 'Sam Giver'), entry(null, OTHER), entry('Two songs', '12'), entry(`${KEY}, ${OTHER}`, '')];
    const read = entriesForReader(entries, false);
    expect(read.map((e) => [e.beforeValue, e.afterValue])).toEqual([
      ['Unknown person', 'Sam Giver'],
      [null, 'Unknown person'],
      ['Two songs', '12'],
      ['Unknown person, Unknown person', ''],
    ]);
    expect(JSON.stringify(read).toLowerCase()).not.toMatch(new RegExp(`${KEY}|${OTHER}`, 'i'));
  });

  it('quotes no key in the summary, for a viewer or an editor', () => {
    const set = entry('', KEY);
    // What the store holds: the generated line quotes the value.
    expect(set.summary).toContain(KEY);
    for (const canEdit of [false, true]) {
      expect(entriesForReader([set], canEdit)[0].summary).toBe('Set PLATFORM on "Welcome" to "Unknown person"');
    }
  });

  it('leaves the key in the values to someone who may edit: their restore puts that person back with it', () => {
    const entries = [entry(KEY, 'Sam Giver')];
    expect(entriesForReader(entries, true)).toEqual(entries);
  });

  it('takes the keys out of a saved version for a viewer, at any depth', () => {
    const saved = { revision: 3, snapshot: { items: [{ id: 1, attributeValues: { PLATFORM: { Value: KEY }, TITLE: { Value: 'Welcome' } } }] } };
    expect(snapshotForViewer(saved)).toEqual({
      revision: 3,
      snapshot: { items: [{ id: 1, attributeValues: { PLATFORM: { Value: 'Unknown person' }, TITLE: { Value: 'Welcome' } } }] },
    });
  });
});
