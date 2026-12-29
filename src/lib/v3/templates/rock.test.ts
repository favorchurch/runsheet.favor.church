import { beforeEach, describe, expect, it } from '@jest/globals';
import { TEMPLATE_ATTRIBUTES, TEMPLATE_ATTRIBUTE_LIST } from './model';
import {
  TemplateAttributeConflictError,
  ensureTemplateAttributes,
  getTemplateChannel,
  listTemplateChannels,
  readTemplateAttributes,
  applyAttributeWrites,
  setTemplateAttribute,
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

  it('fails on an answer for another channel', async () => {
    const answer = (body: unknown) => getTemplateChannel({ ...fake.client(), get: async () => body }, 60);
    const right = { Id: 60, Name: 'MNL // Runsheet Master Template', ContentChannelTypeId: 13 };
    const { Id: _id, ...noId } = right;
    await expect(answer({ ...right, Id: 61 })).rejects.toThrow('Invalid Rock response: /ContentChannels/60');
    expect(await answer(right)).toEqual(right);
    expect(await answer(noId)).toEqual(noId);
    expect(await answer(null)).toBeNull();
  });

  it('reads a missing or non-runsheet channel as null', async () => {
    fake.addChannel('Something else', 60, 9);
    expect(await getTemplateChannel(fake.client(), 999)).toBeNull();
    expect(await getTemplateChannel(fake.client(), 60)).toBeNull();
    expect(await getTemplateChannel(fake.client(), -1)).toBeNull();
  });
});

describe('clearing a template attribute', () => {
  let fake: FakeRock;
  const TYPE = TEMPLATE_ATTRIBUTES.type.key;
  const DEFAULT = TEMPLATE_ATTRIBUTES.isDefault.key;
  beforeEach(() => {
    fake = new FakeRock();
    for (const a of TEMPLATE_ATTRIBUTE_LIST) fake.addAttribute(a.key, a.guid);
    fake.addChannel('MNL // Runsheet Master Template', 10);
  });

  it('deletes only this channel\'s value row instead of posting an empty value', async () => {
    fake.setValue(20, TYPE, 'youth');
    fake.setValue(10, TYPE, 'sunday');

    await setTemplateAttribute(fake.client(), { channelId: 10, key: TYPE, value: '' });

    expect(fake.valueOf(10, TYPE)).toBeNull();
    expect(fake.valueOf(20, TYPE)).toBe('youth');
    expect(fake.writes().map((w) => w.method)).toEqual(['DELETE']);
    expect(fake.writes()[0].path).toMatch(/^\/AttributeValues\/\d+$/);
  });

  it('is a no-op when the channel has no value row', async () => {
    await setTemplateAttribute(fake.client(), { channelId: 10, key: TYPE, value: '' });
    expect(fake.writes()).toEqual([]);
  });

  it('reads no value rows when the attribute is absent', async () => {
    fake.setValue(10, TYPE, 'sunday');
    fake.attributes = [];

    await setTemplateAttribute(fake.client(), { channelId: 10, key: TYPE, value: '' });

    expect(fake.requests.some((r) => r.path === '/AttributeValues')).toBe(false);
    expect(fake.writes()).toEqual([]);
  });

  it('treats a 404 on the row delete as already cleared', async () => {
    fake.setValue(10, TYPE, 'sunday');
    fake.beforeRequest = (request) => {
      if (request.method === 'DELETE') throw new Error('Rock API error: 404 {"Message":"gone"}');
    };

    await expect(setTemplateAttribute(fake.client(), { channelId: 10, key: TYPE, value: '' })).resolves.toBeUndefined();
    expect(fake.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1);
  });

  it('rethrows any other error from the row delete', async () => {
    fake.setValue(10, TYPE, 'sunday');
    fake.beforeRequest = (request) => {
      if (request.method === 'DELETE') throw new Error('Rock API error: 500 boom');
    };

    await expect(setTemplateAttribute(fake.client(), { channelId: 10, key: TYPE, value: '' })).rejects.toThrow('500 boom');
  });

  it('still posts a non-empty value to the attribute value endpoint', async () => {
    await setTemplateAttribute(fake.client(), { channelId: 10, key: TYPE, value: 'youth' });

    expect(fake.writes().map((w) => [w.method, w.path])).toEqual([['POST', '/ContentChannels/AttributeValue/10']]);
    expect(fake.valueOf(10, TYPE)).toBe('youth');
  });

  it('applies a clear and a set in order: the clear is a delete, then the set posts', async () => {
    fake.setValue(10, TYPE, 'sunday');

    await applyAttributeWrites(fake.client(), [
      { channelId: 10, key: TYPE, value: '' },
      { channelId: 10, key: DEFAULT, value: 'True' },
    ]);

    expect(fake.writes().map((w) => w.method)).toEqual(['DELETE', 'POST']);
    expect(fake.valueOf(10, TYPE)).toBeNull();
    expect(fake.valueOf(10, DEFAULT)).toBe('True');
  });

  it('the fake rejects an empty attribute value on the endpoint, as Rock preview does', async () => {
    await expect(
      fake.client().post('/ContentChannels/AttributeValue/10', undefined, { attributeKey: TYPE, attributeValue: '' }),
    ).rejects.toThrow('attributeValue.String: A value is required but was not present in the request.');
  });
});
