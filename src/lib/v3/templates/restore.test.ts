import { describe, expect, it } from '@jest/globals';
import { BACKUP_KIND, BACKUP_VERSION, runRestore, type TemplateBackup } from './migration';
import { TEMPLATE_ATTRIBUTE_LIST } from './model';
import { attributeHasValues, type TemplateRock } from './rock';
import { FakeRock } from './testing/fakeRock';

const now = () => new Date('2026-12-29T00:00:00Z');
const target = { env: 'preview' as const, rockHost: 'rock-preview.favor.church' };
const options = { ...target, apply: true, now, writeBackup: async () => 'backup.json' };
/** Taken before the template attributes were made: a restore takes them out again where no template uses them. */
const before: TemplateBackup = {
  kind: BACKUP_KIND,
  version: BACKUP_VERSION,
  purpose: 'pre-migration',
  createdAt: now().toISOString(),
  ...target,
  attributes: TEMPLATE_ATTRIBUTE_LIST.map(({ key, guid }) => ({ key, guid, existed: false, id: null })),
  channels: [],
};

function withAttributes(answer?: unknown): { fake: FakeRock; rock: TemplateRock } {
  const fake = new FakeRock();
  for (const { key, guid } of TEMPLATE_ATTRIBUTE_LIST) fake.addAttribute(key, guid);
  const client = fake.client();
  const rock: TemplateRock = answer === undefined ? client : { ...client, get: async (path, params) => (path === '/AttributeValues' ? answer : client.get(path, params)) };
  return { fake, rock };
}

describe('restoring templates to before their attributes were made', () => {
  it.each([null, '', 'text', {}])('deletes nothing when the values cannot be read: %j', async (answer) => {
    const { fake, rock } = withAttributes(answer);
    await expect(attributeHasValues(rock, 1)).rejects.toThrow('invalid list of values for attribute 1');
    await expect(runRestore(rock, before, options)).rejects.toThrow('invalid list of values');
    expect(fake.writes()).toEqual([]);
    expect(fake.attributes).toHaveLength(TEMPLATE_ATTRIBUTE_LIST.length);
  });

  it('still takes out the attributes nothing uses', async () => {
    const { fake, rock } = withAttributes();
    expect((await runRestore(rock, before, options)).readBack).toEqual({ ok: true, diffs: [] });
    expect(fake.attributes).toEqual([]);
  });
});
