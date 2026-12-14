import { beforeEach, describe, expect, it } from '@jest/globals';
import { TEMPLATE_ATTRIBUTES } from './model';
import { StaleTemplateError, pendingDefaultScopes, setSoleDefault } from './defaults';
import { FakeRock } from './testing/fakeRock';

const TYPE = TEMPLATE_ATTRIBUTES.type.key;
const DEFAULT = TEMPLATE_ATTRIBUTES.isDefault.key;

let fake: FakeRock;
beforeEach(() => {
  fake = new FakeRock();
  for (const a of Object.values(TEMPLATE_ATTRIBUTES)) fake.addAttribute(a.key, a.guid);
  for (const [id, name] of [[10, 'MNL // Runsheet Master Template'], [11, 'MNL // Other // Runsheet Master Template']] as const) {
    fake.addChannel(name, id);
    fake.setValue(id, TYPE, 'sunday');
  }
  fake.setValue(10, DEFAULT, 'True');
});

describe('setSoleDefault', () => {
  it('runs changes for one campus and type one after another, never interleaved', async () => {
    fake.yieldBetweenRequests = true;
    const tags: string[] = [];
    const tagged = (tag: string) => {
      const base = fake.client();
      const wrap =
        <A extends unknown[]>(fn: (...args: A) => Promise<unknown>) =>
        (...args: A) => {
          tags.push(tag);
          return fn(...args);
        };
      return { get: wrap(base.get), post: wrap(base.post), patch: wrap(base.patch), delete: wrap(base.delete) };
    };

    await Promise.all([
      setSoleDefault(tagged('A'), { id: 11, campus: 'MNL', type: 'sunday' }),
      setSoleDefault(tagged('B'), { id: 10, campus: 'MNL', type: 'sunday' }),
    ]);

    expect(tags.join('').replace(/(.)\1+/g, '$1')).toBe('AB');
    expect(fake.valueOf(10, DEFAULT)).toBe('True');
    expect(fake.valueOf(11, DEFAULT)).toBe('False');
  });

  it('refuses a template deleted before its turn, without writing', async () => {
    await expect(setSoleDefault(fake.client(), { id: 99, campus: 'MNL', type: 'sunday' })).rejects.toBeInstanceOf(StaleTemplateError);
    expect(fake.writes()).toEqual([]);
    expect(fake.valueOf(10, DEFAULT)).toBe('True');
  });

  it('refuses a template whose type changed before its turn, without writing', async () => {
    fake.setValue(11, TYPE, 'youth');
    await expect(setSoleDefault(fake.client(), { id: 11, campus: 'MNL', type: 'sunday' })).rejects.toThrow(
      'This template changed while you were saving.',
    );
    expect(fake.writes()).toEqual([]);
  });

  it('a failed change does not block the next one for the same campus and type', async () => {
    const failed = setSoleDefault(fake.client(), { id: 99, campus: 'MNL', type: 'sunday' });
    const next = setSoleDefault(fake.client(), { id: 11, campus: 'MNL', type: 'sunday' });

    await expect(failed).rejects.toBeInstanceOf(StaleTemplateError);
    await expect(next).resolves.toBeUndefined();
    expect(fake.valueOf(11, DEFAULT)).toBe('True');
    expect(fake.valueOf(10, DEFAULT)).toBe('False');
    expect(pendingDefaultScopes()).toBe(0);
  });
});
