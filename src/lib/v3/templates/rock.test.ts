import { beforeEach, describe, expect, it } from '@jest/globals';
import { TEMPLATE_ATTRIBUTES, TEMPLATE_ATTRIBUTE_LIST } from './model';
import {
  TemplateAttributeConflictError,
  ensureTemplateAttributes,
  getTemplateChannel,
  listTemplateChannels,
  readTemplateAttributes,
} from './rock';
import { FakeRock } from './testing/fakeRock';

describe('template attribute storage', () => {
  let fake: FakeRock;
  beforeEach(() => {
    fake = new FakeRock();
  });

  it('creates the missing attributes with their fixed GUIDs, typed and qualified to runsheet channels', async () => {
    fake.addAttribute(TEMPLATE_ATTRIBUTES.type.key, TEMPLATE_ATTRIBUTES.type.guid);

    const states = await ensureTemplateAttributes(fake.client());

    expect(states.every((s) => s.id !== null)).toBe(true);
    const posts = fake.writes().filter((w) => w.path === '/Attributes');
    expect(posts.map((p) => (p.body as { Guid: string }).Guid)).toEqual([
      TEMPLATE_ATTRIBUTES.isDefault.guid,
      TEMPLATE_ATTRIBUTES.name.guid,
    ]);
    expect(posts[0].body).toEqual(
      expect.objectContaining({ FieldTypeId: 3, EntityTypeQualifierColumn: 'ContentChannelTypeId', EntityTypeQualifierValue: '13' }),
    );
  });

  it('is idempotent', async () => {
    await ensureTemplateAttributes(fake.client());
    const before = fake.writes().length;
    await ensureTemplateAttributes(fake.client());
    expect(fake.writes()).toHaveLength(before);
    expect(fake.attributes).toHaveLength(TEMPLATE_ATTRIBUTE_LIST.length);
  });

  it('refuses when another attribute already uses a template key on runsheet channels', async () => {
    fake.addAttribute(TEMPLATE_ATTRIBUTES.isDefault.key, '00000000-0000-0000-0000-000000000000');

    await expect(readTemplateAttributes(fake.client())).rejects.toBeInstanceOf(TemplateAttributeConflictError);
    await expect(ensureTemplateAttributes(fake.client())).rejects.toBeInstanceOf(TemplateAttributeConflictError);
    expect(fake.writes()).toHaveLength(0);
  });

  it('lists only template channels, oldest first', async () => {
    fake.addChannel('MNL // Youth // Runsheet Master Template', 30);
    fake.addChannel('MNL // Runsheet Master Template', 10);
    fake.addChannel('MNL Crowne // August 9, 2026 // 10AM', 20);
    fake.addChannel('Runsheet Master Template notes', 40);
    fake.addChannel('MNL // Runsheet Master Template', 50, 9);

    expect((await listTemplateChannels(fake.client())).map((c) => c.Id)).toEqual([10, 30]);
  });

  it('reads a missing or non-runsheet channel as null', async () => {
    fake.addChannel('Something else', 60, 9);
    expect(await getTemplateChannel(fake.client(), 999)).toBeNull();
    expect(await getTemplateChannel(fake.client(), 60)).toBeNull();
    expect(await getTemplateChannel(fake.client(), -1)).toBeNull();
  });
});
