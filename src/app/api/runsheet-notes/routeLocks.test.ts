import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { assertCallerMayWrite, callerSession, runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { PREACHER_NOTES_ATTRIBUTE_KEY, PREACHER_NOTES_COUNT_ERROR_MESSAGE } from '@/lib/preacherNotes';
import { uploadRockBinaryFile } from '@/server-actions/internal/rockContentUpload';
import { rockDelete, rockGet, rockPost } from '@/server-actions/internal/rockFetch';
import {
  resetPreacherNotesAttributeCache,
  setPreacherNotesAttributeValue,
} from '@/server-actions/internal/rockPreacherNotesAttribute';
import { WRITE_LOCK_BUSY_MESSAGE, WRITE_LOCK_UNAVAILABLE_MESSAGE } from '@/server-actions/internal/writeLock';
import { rockUnlinkPreacherNote } from '@/server-actions/rockPreacherNotes';
import { fakeRedis } from '@/server-actions/v3/plan/__fixtures__/fakeRedis';
import { DELETE as deleteNote } from './route';
import { POST as postUpload } from './upload/route';

jest.mock('@/server-actions/internal/redisClient', () =>
  jest.requireActual<typeof import('@/server-actions/v3/plan/__fixtures__/fakeRedis')>('@/server-actions/v3/plan/__fixtures__/fakeRedis').fakeRedisClient,
);
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockDelete: jest.fn(),
  rockGet: jest.fn(),
  rockPatch: jest.fn(),
  rockPost: jest.fn(),
}));
jest.mock('@/server-actions/internal/rockContentUpload', () => ({ uploadRockBinaryFile: jest.fn() }));

const CHANNEL = 42;
const KEY = `preacher-notes:${CHANNEL}`;
const GUID = 'a1b2c3d4-0000-4000-8000-0123456789ab';
const KEPT = { name: 'kept.pdf', path: 'BinaryFile/b1b2c3d4-0000-4000-8000-0123456789ab' };
const editor = {
  rolesMap: { editor: ['7001'], viewer: ['7001'] },
  access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
} as any;
const assistant: CallerSession = { ...editor, personId: 1, personIds: [1] };

/** What the runsheet's note list holds in the made-up Rock. */
let stored: Array<{ name: string; path: string }>;

const READ = `GET /ContentChannels/${CHANNEL}`;
const FIND_ATTRIBUTE = ['GET /EntityTypes', 'GET /Attributes'];
const WRITE = `POST /ContentChannels/AttributeValue/${CHANNEL}`;
const writes = () => fakeRedis.log.filter((entry) => /^(UPLOAD|POST|PATCH|DELETE) /.test(entry));
const unlocked = (entries: string[]) => entries.filter((entry) => !/^(un)?lock /.test(entry));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  fakeRedis.reset();
  resetPreacherNotesAttributeCache();
  stored = [KEPT];
  jest.mocked(getRockSession).mockResolvedValue(editor);
  jest.mocked(rockGet).mockImplementation((async (url: string) => {
    fakeRedis.log.push(`GET ${url}`);
    if (url === '/EntityTypes') return [{ Id: 209 }];
    if (url === '/Attributes') return [{ Id: 8888 }];
    return {
      Name: 'MNL Service // August 16, 2026 // 10AM',
      ContentChannelTypeId: 13,
      AttributeValues: { [PREACHER_NOTES_ATTRIBUTE_KEY]: { Value: JSON.stringify(stored) } },
    };
  }) as any);
  jest.mocked(rockPost).mockImplementation((async (url: string, _body: unknown, params: { attributeValue: string }) => {
    fakeRedis.log.push(`POST ${url}`);
    stored = JSON.parse(params.attributeValue);
  }) as any);
  jest.mocked(rockDelete).mockImplementation((async (url: string) => {
    fakeRedis.log.push(`DELETE ${url}`);
  }) as any);
  jest.mocked(uploadRockBinaryFile).mockImplementation(async () => {
    fakeRedis.log.push('UPLOAD /BinaryFiles/Upload');
    return { id: 7, guid: GUID };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const answer = async (response: Response) => ({ status: response.status, body: await response.json() });
const upload = async () => {
  const form = new FormData();
  form.append('file', new File(['%PDF-1.4 sample'], 'notes.pdf', { type: 'application/pdf' }));
  return answer(await postUpload(new Request(`http://localhost/api/runsheet-notes/upload?channelId=${CHANNEL}`, { method: 'POST', body: form })));
};
const removeByRoute = async () =>
  answer(
    await deleteNote(
      new Request(`http://localhost/api/runsheet-notes?channelId=${CHANNEL}&path=${encodeURIComponent(KEPT.path)}`, { method: 'DELETE' }),
    ),
  );
const removeByAction = () => rockUnlinkPreacherNote(CHANNEL, KEPT.path);

/** The access check, then the list read and write under the lock. */
const removeRequests = [READ, `lock ${KEY}`, READ, ...FIND_ATTRIBUTE, WRITE, `unlock ${KEY}`];

const actions = [
  {
    name: 'upload',
    run: upload,
    saved: { status: 200, body: { success: true } },
    refused: (error: string) => ({ status: 500, body: { error } }),
    // The access check and the two checks before the file is sent stay outside the lock.
    free: [READ, READ, 'UPLOAD /BinaryFiles/Upload', `lock ${KEY}`, READ, ...FIND_ATTRIBUTE, WRITE, `unlock ${KEY}`],
    // The file is sent before the lock is asked for, and stays in Rock when the list cannot be written.
    sentBeforeTheLock: ['UPLOAD /BinaryFiles/Upload'],
  },
  {
    name: 'remove by route',
    run: removeByRoute,
    saved: { status: 200, body: { success: true, notes: [] } },
    refused: (error: string) => ({ status: 500, body: { error } }),
    free: removeRequests,
    sentBeforeTheLock: [],
  },
  {
    name: 'remove by action',
    run: removeByAction,
    saved: { success: true, notes: [] },
    refused: (error: string) => ({ success: false, error }),
    free: removeRequests,
    sentBeforeTheLock: [],
  },
];

describe.each(actions)('note $name and its lock', ({ run, saved, refused, free, sentBeforeTheLock }) => {
  it('reads and writes the list under it', async () => {
    await expect(run()).resolves.toMatchObject(saved);

    expect(fakeRedis.log).toEqual(free);
  });

  it('writes no list and says why while another request holds it', async () => {
    fakeRedis.hold(KEY);
    // Reading the uploaded form needs the real event loop, so only the clock is stepped.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    let settled = false;

    const pending = run().finally(() => (settled = true));
    while (!settled) {
      await new Promise((resolve) => setImmediate(resolve));
      await jest.advanceTimersByTimeAsync(100);
    }

    await expect(pending).resolves.toEqual(refused(WRITE_LOCK_BUSY_MESSAGE));
    expect(writes()).toEqual(sentBeforeTheLock);
    expect(stored).toEqual([KEPT]);
  });

  it('still saves for the website with Redis down, sending the same requests', async () => {
    fakeRedis.down = true;

    await expect(run()).resolves.toMatchObject(saved);

    expect(fakeRedis.log).toEqual(unlocked(free));
  });

  it('refuses an assistant with Redis down and writes no list', async () => {
    fakeRedis.down = true;

    await expect(runAsCaller(assistant, run as () => Promise<unknown>, { writes: true })).resolves.toEqual(
      refused(WRITE_LOCK_UNAVAILABLE_MESSAGE),
    );
    expect(writes()).toEqual(sentBeforeTheLock);
  });
});

describe('a caller who may not write', () => {
  const REFUSED = 'Rock writes are not available on this path.';
  const refusedRun = <T>(work: () => Promise<T>) => runAsCaller(assistant, work);
  /** Refuses a write as rockFetch and the upload do. */
  const asRockWould = () => {
    const post = jest.mocked(rockPost).getMockImplementation()!;
    jest.mocked(rockPost).mockImplementation((async (...args: Parameters<typeof rockPost>) => {
      assertCallerMayWrite({ method: 'POST', path: args[0] });
      return post(...args);
    }) as any);
    const send = jest.mocked(uploadRockBinaryFile).getMockImplementation()!;
    jest.mocked(uploadRockBinaryFile).mockImplementation(async (...args) => {
      assertCallerMayWrite({ method: 'POST', path: '/BinaryFiles/Upload' });
      return send(...args);
    });
  };
  beforeEach(asRockWould);

  it.each([
    ['upload', upload, { status: 403, body: { error: REFUSED } }, [READ, READ]],
    ['remove by route', removeByRoute, { status: 403, body: { error: REFUSED } }, [READ]],
    ['remove by action', removeByAction, { success: false, error: REFUSED }, [READ]],
  ])('%s asks for no lock and writes nothing', async (_name, run, answered, requests) => {
    await expect(refusedRun(run as () => Promise<unknown>)).resolves.toEqual(answered);

    expect(fakeRedis.log).toEqual(requests);
  });

  it('is not told that removing a note which is not listed is done', async () => {
    await expect(refusedRun(() => rockUnlinkPreacherNote(CHANNEL, 'BinaryFile/not-listed'))).resolves.toEqual({
      success: false,
      error: REFUSED,
    });
  });

  it('is refused by the list write itself, before anything is looked up', async () => {
    await expect(refusedRun(() => setPreacherNotesAttributeValue(CHANNEL, [KEPT]))).rejects.toThrow(REFUSED);

    expect(fakeRedis.log).toEqual([]);
  });

  it('leaves a website upload beside it to succeed', async () => {
    // No attribute yet, so the website's write looks it up and creates it once for everyone waiting.
    const get = jest.mocked(rockGet).getMockImplementation()!;
    // Holds any lookup the refused caller starts until the upload has reached the same point, so the two overlap.
    let release = () => {};
    const uploadCaughtUp = new Promise<void>((resolve) => (release = resolve));
    let fileSent = false;
    jest.mocked(uploadRockBinaryFile).mockImplementation(async () => {
      fileSent = true;
      return { id: 7, guid: GUID };
    });
    jest.mocked(rockGet).mockImplementation((async (...args: Parameters<typeof rockGet>) => {
      if (args[0] === '/EntityTypes' && callerSession()) await uploadCaughtUp;
      // The upload's read of the list under the lock: its write follows with no further wait.
      else if (fileSent && args[0] === `/ContentChannels/${CHANNEL}`) setTimeout(release, 50);
      if (args[0] === '/Attributes') return [];
      return args[0] === '/FieldTypes' ? [{ Id: 2 }] : get(...args);
    }) as any);
    jest.mocked(rockPost).mockImplementation((async (url: string, _body: unknown, params?: { attributeValue: string }) => {
      assertCallerMayWrite({ method: 'POST', path: url });
      if (url === '/Attributes') return 8888;
      stored = JSON.parse(params!.attributeValue);
    }) as any);

    const [refused, uploaded] = await Promise.allSettled([
      refusedRun(() => setPreacherNotesAttributeValue(CHANNEL + 1, [KEPT])),
      upload(),
    ]);

    expect(refused).toMatchObject({ status: 'rejected', reason: { message: REFUSED } });
    expect(uploaded).toMatchObject({ status: 'fulfilled', value: { status: 200, body: { success: true } } });
  });
});

it('keeps the count limit answer when the list filled up while the file was being sent', async () => {
  jest.mocked(uploadRockBinaryFile).mockImplementation(async () => {
    stored = Array.from({ length: 10 }, (_, i) => ({ ...KEPT, name: `${i}.pdf` }));
    return { id: 7, guid: GUID };
  });

  await expect(upload()).resolves.toEqual({ status: 400, body: { error: PREACHER_NOTES_COUNT_ERROR_MESSAGE } });
});
