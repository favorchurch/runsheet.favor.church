import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockGetRunsheetDetails } from './rockGetRunsheetDetails';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPatch: jest.fn(),
  rockDelete: jest.fn(),
}));

const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);
const caller = { personId: 1, personIds: [1] } as CallerSession;

const CHANNEL = {
  Id: 1,
  Name: 'MNL Service // August 16, 2026 // 10AM',
  ContentChannelTypeId: 13,
};

const ATTRIBUTES = [
  { Id: 10, Key: 'ACTIVITYTITLE', Name: 'Activity' },
  { Id: 12, Key: 'PLATFORM', Name: 'Anchor / Preacher', FieldTypeId: 18 },
];

/** The person cell stores a person id; the People record decides the name shown. */
function seedPerson(personId: string, first: string, last: string) {
  mockRockGet.mockImplementation((async (url: string) => {
    if (url === '/ContentChannels/1') return CHANNEL;
    if (url === '/Attributes') return ATTRIBUTES;
    if (url === '/ContentChannelItems') {
      return [{ Id: 100, Title: 'Welcome', Order: 1, AttributeValues: { PLATFORM: { Value: personId } } }];
    }
    if (url === '/People') return [{ Id: Number(personId), FirstName: first, LastName: last }];
    return [];
  }) as any);
}

/** The person cell's display name is stored on its attribute value, so no People read is needed. */
function seedPersistedName(personId: string, text: string) {
  mockRockGet.mockImplementation((async (url: string) => {
    if (url === '/ContentChannels/1') return CHANNEL;
    if (url === '/Attributes') return ATTRIBUTES;
    if (url === '/ContentChannelItems') {
      return [{ Id: 100, Title: 'Welcome', Order: 1, AttributeValues: { PLATFORM: { Value: personId } } }];
    }
    if (url === '/AttributeValues') return [{ Value: personId, PersistedTextValue: text }];
    return [];
  }) as any);
}

async function shownName(fresh = false): Promise<unknown> {
  const read = () => rockGetRunsheetDetails(1);
  const result = fresh ? await runAsCaller(caller, read, { fresh: true }) : await read();
  expect(result.success).toBe(true);
  return result.data!.items[0].attributeValues.PLATFORM;
}

describe('rockGetRunsheetDetails person names with fresh reads', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRockSession.mockResolvedValue({
      rolesMap: { viewer: ['7001'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
    } as any);
  });

  it('shows the name Rock holds on a fresh read, and leaves the remembered name as it was', async () => {
    seedPerson('6101', 'Jane', 'Doe');
    await expect(shownName()).resolves.toBe('Jane Doe');

    seedPerson('6101', 'Janet', 'Doe');
    await expect(shownName(true)).resolves.toBe('Janet Doe');
    await expect(shownName()).resolves.toBe('Jane Doe');
  });

  it('does not remember a stored display name from a fresh read', async () => {
    seedPersistedName('6103', 'Pat Stored');
    await expect(shownName(true)).resolves.toBe('Pat Stored');

    seedPersistedName('6103', 'Pat Renamed');
    await expect(shownName()).resolves.toBe('Pat Renamed');
  });

  it('does not remember a name from a fresh read', async () => {
    seedPerson('6102', 'Maya', 'Example');
    await expect(shownName(true)).resolves.toBe('Maya Example');

    seedPerson('6102', 'Miles', 'Example');
    await expect(shownName()).resolves.toBe('Miles Example');
  });
});
