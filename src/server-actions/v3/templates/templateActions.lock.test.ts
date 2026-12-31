import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { TEMPLATE_ATTRIBUTES } from '@/lib/v3/templates/model';
import { FakeRock } from '@/lib/v3/templates/testing/fakeRock';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { WRITE_LOCK_BUSY_MESSAGE, WRITE_LOCK_UNAVAILABLE_MESSAGE } from '@/server-actions/internal/writeLock';
import { fakeRedis } from '@/server-actions/v3/plan/__fixtures__/fakeRedis';
import { createTemplate, deleteTemplate, duplicateTemplate, setDefaultTemplate, updateTemplateSettings } from './templateActions';

jest.mock('@/server-actions/internal/redisClient', () =>
  jest.requireActual<typeof import('@/server-actions/v3/plan/__fixtures__/fakeRedis')>('@/server-actions/v3/plan/__fixtures__/fakeRedis').fakeRedisClient,
);
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPatch: jest.fn(),
  rockDelete: jest.fn(),
}));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('@/v3/actions/server/invalidateService', () => ({ invalidateServiceCaches: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

const TYPE = TEMPLATE_ATTRIBUTES.type.key;
const DEFAULT = TEMPLATE_ATTRIBUTES.isDefault.key;
const MASTER = 10;
const YOUTH = 11;
const editor = {
  rolesMap: { editor: ['7001'], viewer: ['7001'] },
  access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
} as any;
const assistant: CallerSession = { ...editor, personId: 1, personIds: [1] };

let fake: FakeRock;

/** Each Rock request goes into the lock log, so one list shows what happened under which lock. */
const logged =
  <A extends unknown[], R>(method: string, send: (path: string, ...rest: A) => Promise<R>) =>
  (path: string, ...rest: A) => {
    const params = (method === 'POST' ? rest[1] : undefined) as { attributeKey?: string; attributeValue?: string } | undefined;
    fakeRedis.log.push(`${method} ${path}${params?.attributeKey ? ` ${params.attributeKey}=${params.attributeValue}` : ''}`);
    return send(path, ...rest);
  };
const writes = () => fakeRedis.log.filter((entry) => /^(POST|PATCH|DELETE) /.test(entry));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  fakeRedis.reset();
  fake = new FakeRock();
  for (const attribute of Object.values(TEMPLATE_ATTRIBUTES)) fake.addAttribute(attribute.key, attribute.guid);
  fake.addChannel('MNL // Runsheet Master Template', MASTER);
  fake.setValue(MASTER, TYPE, 'sunday');
  fake.setValue(MASTER, DEFAULT, 'True');
  fake.addChannel('MNL // Youth Night // Runsheet Master Template', YOUTH);
  fake.setValue(YOUTH, TYPE, 'youth');
  const mocks = fake.rockFetchMocks();
  jest.mocked(rockGet).mockImplementation(logged('GET', mocks.rockGet) as any);
  jest.mocked(rockPost).mockImplementation(logged('POST', mocks.rockPost) as any);
  jest.mocked(rockPatch).mockImplementation(logged('PATCH', mocks.rockPatch) as any);
  jest.mocked(rockDelete).mockImplementation(logged('DELETE', mocks.rockDelete) as any);
  jest.mocked(getRockSession).mockResolvedValue(editor);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const GATE = (id: number) => [`GET /ContentChannels/${id}`];
const RECORD = (id: number) => `GET /ContentChannels/${id}`;
const ENSURE = ['GET /EntityTypes', 'GET /Attributes'];
const LIST = 'GET /ContentChannels';
const value = (id: number, key: string, next: string) => `POST /ContentChannels/AttributeValue/${id} ${key}=${next}`;

const actions: Array<{
  name: string;
  run: () => Promise<{ success: boolean }>;
  /** Every lock the action takes; holding any one of them stops it. */
  keys: string[];
  /** The requests and locks of the action when every lock is free. */
  free: () => string[];
}> = [
  {
    name: 'settings',
    run: () => updateTemplateSettings(MASTER, { type: 'youth' }),
    keys: [`template:${MASTER}`, 'template-default:MNL:sunday', 'template-default:MNL:youth'],
    free: () => [
      ...GATE(MASTER),
      `lock template:${MASTER}`,
      RECORD(MASTER),
      'lock template-default:MNL:sunday',
      'lock template-default:MNL:youth',
      RECORD(MASTER),
      ...ENSURE,
      value(MASTER, DEFAULT, 'False'),
      value(MASTER, TYPE, 'youth'),
      LIST,
      value(MASTER, DEFAULT, 'True'),
      LIST,
      RECORD(MASTER),
      'unlock template-default:MNL:youth',
      'unlock template-default:MNL:sunday',
      `unlock template:${MASTER}`,
    ],
  },
  {
    name: 'settings that turn the mark on',
    run: () => updateTemplateSettings(YOUTH, { isDefault: true }),
    keys: [`template:${YOUTH}`, 'template-default:MNL:youth'],
    free: () => [
      ...GATE(YOUTH),
      `lock template:${YOUTH}`,
      RECORD(YOUTH),
      'lock template-default:MNL:youth',
      ...ENSURE,
      LIST,
      value(YOUTH, DEFAULT, 'True'),
      LIST,
      RECORD(YOUTH),
      'unlock template-default:MNL:youth',
      `unlock template:${YOUTH}`,
    ],
  },
  {
    name: 'settings that turn the mark on with a new type',
    run: () => updateTemplateSettings(YOUTH, { type: 'events', isDefault: true }),
    keys: [`template:${YOUTH}`, 'template-default:MNL:events', 'template-default:MNL:youth'],
    free: () => [
      ...GATE(YOUTH),
      `lock template:${YOUTH}`,
      RECORD(YOUTH),
      'lock template-default:MNL:events',
      'lock template-default:MNL:youth',
      ...ENSURE,
      value(YOUTH, TYPE, 'events'),
      LIST,
      value(YOUTH, DEFAULT, 'True'),
      LIST,
      RECORD(YOUTH),
      'unlock template-default:MNL:youth',
      'unlock template-default:MNL:events',
      `unlock template:${YOUTH}`,
    ],
  },
  {
    name: 'set-default',
    run: () => setDefaultTemplate(YOUTH),
    keys: [`template:${YOUTH}`, 'template-default:MNL:youth'],
    free: () => [
      ...GATE(YOUTH),
      `lock template:${YOUTH}`,
      RECORD(YOUTH),
      'lock template-default:MNL:youth',
      ...ENSURE,
      LIST,
      value(YOUTH, DEFAULT, 'True'),
      LIST,
      RECORD(YOUTH),
      'unlock template-default:MNL:youth',
      `unlock template:${YOUTH}`,
    ],
  },
  {
    name: 'delete',
    run: () => deleteTemplate(MASTER),
    keys: [`template:${MASTER}`, 'template-default:MNL:sunday', `runsheet:v3:field:${MASTER}:0:section-change`],
    free: () => [
      ...GATE(MASTER),
      `lock template:${MASTER}`,
      RECORD(MASTER),
      'lock template-default:MNL:sunday',
      RECORD(MASTER),
      RECORD(MASTER),
      `lock runsheet:v3:field:${MASTER}:0:section-change`,
      'GET /ContentChannelItems',
      `DELETE /ContentChannels/${MASTER}`,
      `unlock runsheet:v3:field:${MASTER}:0:section-change`,
      'unlock template-default:MNL:sunday',
      `unlock template:${MASTER}`,
    ],
  },
  {
    name: 'create as default',
    run: () => createTemplate({ name: 'Youth Camp', campus: 'MNL', type: 'youth', isDefault: true }),
    keys: ['template-default:MNL:youth'],
    free: () => [
      'lock template-default:MNL:youth',
      ...ENSURE,
      'POST /ContentChannels',
      value(5003, TYPE, 'youth'),
      value(5003, TEMPLATE_ATTRIBUTES.name.key, 'Youth Camp'),
      value(5003, DEFAULT, 'False'),
      LIST,
      value(5003, DEFAULT, 'True'),
      LIST,
      RECORD(5003),
      'unlock template-default:MNL:youth',
    ],
  },
];
const unlocked = (entries: string[]) => entries.filter((entry) => !/^(un)?lock /.test(entry));

describe.each(actions)('template $name and its locks', ({ run, keys, free }) => {
  it('takes and releases them around its requests', async () => {
    await expect(run()).resolves.toMatchObject({ success: true });

    expect(fakeRedis.log).toEqual(free());
  });

  it.each(keys)('writes nothing and says why while %s is held', async (key) => {
    fakeRedis.hold(key);
    jest.useFakeTimers();

    const pending = run();
    await jest.advanceTimersByTimeAsync(6000);

    await expect(pending).resolves.toEqual({ success: false, error: WRITE_LOCK_BUSY_MESSAGE });
    expect(writes()).toEqual([]);
  });

  it('still saves for the website with Redis down, sending the same requests', async () => {
    fakeRedis.down = true;

    await expect(run()).resolves.toMatchObject({ success: true });

    expect(fakeRedis.log).toEqual(unlocked(free()));
  });

  it('refuses an assistant with Redis down and writes nothing', async () => {
    fakeRedis.down = true;

    await expect(runAsCaller(assistant, run, { writes: true })).resolves.toEqual({
      success: false,
      error: WRITE_LOCK_UNAVAILABLE_MESSAGE,
    });
    expect(writes()).toEqual([]);
  });
});

describe.each<[string, () => Promise<unknown>]>([
  ['create', () => createTemplate({ name: 'Youth Camp', campus: 'MNL', type: 'youth', isDefault: true })],
  ['settings', () => updateTemplateSettings(MASTER, { type: 'youth' })],
  ['duplicate', () => duplicateTemplate(MASTER)],
  ['delete', () => deleteTemplate(MASTER)],
  // The master already is the default: there is nothing to change, and that is still not an answer of done.
  ['set-default of the default', () => setDefaultTemplate(MASTER)],
])('template %s by a caller who may not write', (_name, run) => {
  it('is refused before any lock or request', async () => {
    await expect(runAsCaller(assistant, run)).resolves.toEqual({
      success: false,
      error: 'Rock writes are not available on this path.',
    });
    expect(fakeRedis.log).toEqual([]);
  });
});

describe('a change made while the action waited for a lock', () => {
  const waitFor = async <T>(key: string, run: () => Promise<T>, meanwhile: () => void): Promise<T> => {
    const release = fakeRedis.hold(key);
    jest.useFakeTimers();
    const pending = run();
    await jest.advanceTimersByTimeAsync(300);
    meanwhile();
    release();
    await jest.advanceTimersByTimeAsync(300);
    return pending;
  };
  const anotherTakesTheDefault = () => {
    fake.setValue(MASTER, DEFAULT, 'False');
    fake.setValue(YOUTH, TYPE, 'sunday');
    fake.setValue(YOUTH, DEFAULT, 'True');
  };

  it('a rename does not take back a default another template took', async () => {
    const result = await waitFor(
      'template-default:MNL:sunday',
      () => updateTemplateSettings(MASTER, { name: 'Sunday' }),
      anotherTakesTheDefault,
    );

    expect(result).toMatchObject({ success: true, template: { name: 'Sunday', isDefault: false } });
    expect(fake.valueOf(YOUTH, DEFAULT)).toBe('True');
    expect(fake.valueOf(MASTER, DEFAULT)).toBe('False');
  });

  it('a template deleted while another delete waited is reported as gone', async () => {
    const result = await waitFor(
      `template:${YOUTH}`,
      () => deleteTemplate(YOUTH),
      () => fake.channels.delete(YOUTH),
    );

    expect(result).toEqual({ success: false, error: 'This template no longer exists.' });
    expect(writes()).toEqual([]);
  });

  it('a delete reports the default mark as it is under the lock', async () => {
    const result = await waitFor('template-default:MNL:sunday', () => deleteTemplate(MASTER), anotherTakesTheDefault);

    expect(result).toMatchObject({ success: true, wasDefault: false });
  });

  it('set-default follows a type changed while it waited for the template', async () => {
    const result = await waitFor(
      `template:${YOUTH}`,
      () => setDefaultTemplate(YOUTH),
      () => fake.setValue(YOUTH, TYPE, 'events'),
    );

    expect(result).toMatchObject({ success: true, template: { type: 'events', isDefault: true } });
    expect(fakeRedis.log).toContain('lock template-default:MNL:events');
    expect(fake.valueOf(MASTER, DEFAULT)).toBe('True');
  });
});
