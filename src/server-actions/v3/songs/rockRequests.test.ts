/**
 * What the song actions ask Rock, word for word, and what an editor and Find get from the answers.
 * The fake Rock of songs.test.ts answers by path, so a filter or a field dropped from a request
 * would pass there. The actions are loaded inside the tests, so that without them these tests fail
 * one by one.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorOf, viewerOf } from '@/lib/v3/services/testSessions';
import { rockGet } from '@/server-actions/internal/rockFetch';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

const session = jest.mocked(getRockSession);
const rock = jest.mocked(rockGet);

type Answer = Record<string, any>;
type Act = (songId?: number) => Promise<Answer>;
const action = (file: string, name: string): Act => jest.requireActual<Record<string, Act>>(file)[name];

let songs: Array<Record<string, unknown>>;

beforeEach(() => {
  jest.resetAllMocks();
  songs = [];
  session.mockResolvedValue(editorOf('MNL') as never);
  rock.mockImplementation((async (path: string) => {
    if (path === '/Attributes') return [{ Id: 10302, Key: 'SONGITEMID' }, { Id: 9010, Key: 'ACTIVITYTITLE' }, { Id: 9011, Key: 'SONGKEYS' }];
    return path === '/ContentChannelItems' ? songs : [];
  }) as never);
});

const LIST = { mustBeList: true };
const request = (path: string, $filter: string, $select: string, more: Record<string, string> = {}) => [
  path,
  { $filter, $select, ...more },
  undefined,
  LIST,
];

describe('what Rock is asked', () => {
  it('reads the library with the fields a song is made of', async () => {
    await action('./readLibrary', 'readLibrary')();
    expect(rock.mock.calls).toEqual([
      request('/ContentChannelItems', 'ContentChannelId eq 18', 'Id,Title,Content,Status,CreatedDateTime,ModifiedDateTime', {
        $orderby: 'Title asc',
      }),
    ]);
  });

  it('reads the two row fields, every runsheet row with the songs, and every runsheet', async () => {
    await action('./readSongUsage', 'readSongUsage')();
    expect(rock.mock.calls).toEqual([
      request(
        '/Attributes',
        "EntityTypeId eq 208 and EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '13' and (Key eq 'SONGITEMID' or Key eq 'ACTIVITYTITLE' or Key eq 'SONGKEYS')",
        'Id,Key',
      ),
      request('/AttributeValues', "(AttributeId eq 10302 or AttributeId eq 9010 or AttributeId eq 9011) and Value ne ''", 'AttributeId,EntityId,Value'),
      request('/ContentChannelItems', 'ContentChannelTypeId eq 13 or ContentChannelId eq 18', 'Id,ContentChannelId,Order,Title,Content'),
      request('/ContentChannels', 'ContentChannelTypeId eq 13', 'Id,Name,Guid,ForeignId'),
    ]);
  });

  it('still reads usage when Rock has no SONGKEYS field', async () => {
    rock.mockImplementation((async (path: string) => path === '/Attributes' ? [{ Id: 10302, Key: 'SONGITEMID' }, { Id: 9010, Key: 'ACTIVITYTITLE' }] : []) as never);
    await action('./readSongUsage', 'readSongUsage')();
    expect(rock.mock.calls).toContainEqual(request('/AttributeValues', "(AttributeId eq 10302 or AttributeId eq 9010) and Value ne ''", 'AttributeId,EntityId,Value'));
    expect(rock.mock.calls).toHaveLength(4);
  });
});

describe('what comes back', () => {
  const two = () => [
    { Id: 1, Title: 'Unfailing', Status: 2, Content: '**Key:** G' },
    { Id: 2, Title: 'Unfailing (Live)', Status: 2, Content: '' },
  ];

  it('gives an editor one song with its double mark and what it lacks', async () => {
    songs = two();
    const answer = await action('./readSong', 'readSong')(1);
    expect(answer).toMatchObject({ ok: true, canEdit: true, song: { id: 1, double: true } });
    expect(answer.song.missing).toEqual(['artist', 'BPM', 'time', 'CCLI', 'themes', 'lyrics']);
  });

  it('gives a reader the same song with neither', async () => {
    songs = two();
    session.mockResolvedValue(viewerOf('MNL') as never);
    const answer = await action('./readSong', 'readSong')(1);
    expect(answer).toMatchObject({ ok: true, canEdit: false, song: { id: 1 } });
    expect(answer.song).not.toHaveProperty('double');
    expect(answer.song).not.toHaveProperty('missing');
  });

  it('gives Find the words only, in lower case and on one line, and no song without words', async () => {
    songs = [
      {
        Id: 1,
        Title: 'All My Days',
        Status: 2,
        Content: '## Verse 1\nFirst Light\nOver [chart](https://files.example/c.pdf) the Wall https://youtu.be/abc',
      },
      { Id: 2, Title: 'Empty', Status: 2, Content: '' },
    ];
    expect(await action('./readLibraryWords', 'readLibraryWords')()).toEqual({
      ok: true,
      words: { 1: 'first light over the wall' },
    });
  });
});
