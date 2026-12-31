import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { ROCK_CAMPUS_CODES } from '@/lib/rosterAccess';
import { ALL_CAMPUSES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { findRockPeople, searchRockPeople } from './searchRockPeople';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);

const id = (code: RunsheetCampusCode) =>
  Number(Object.keys(ROCK_CAMPUS_CODES).find((key) => ROCK_CAMPUS_CODES[Number(key)] === code));
const MNL = id('MNL');
const BNE = id('BNE');
const SEL = id('SEL');

function editor(view: string[], edit: string[]) {
  return { rolesMap: { editor: ['7001'] }, access: { runsheetCampuses: view, runsheetEditCampuses: edit } } as any;
}
const manila = editor(['MNL'], ['MNL']);
const global = editor([ALL_CAMPUSES], [ALL_CAMPUSES]);

const row = (Id: number, over: Record<string, unknown> = {}) => ({
  Id,
  FirstName: `First${Id}`,
  NickName: `Nick${Id}`,
  LastName: 'Testcruz',
  Email: `p${Id}@example.test`,
  PrimaryCampusId: MNL,
  ...over,
});
const rows = (from: number, count: number) => Array.from({ length: count }, (_, i) => row(from + i));

/** Rock answering the first and second `/People` call; it ignores the filter, as a broken Rock would. */
function answers(...list: unknown[]) {
  for (const answer of list) {
    if (answer instanceof Error) mockGet.mockRejectedValueOnce(answer);
    else mockGet.mockResolvedValueOnce(answer);
  }
}
const params = (call: number) => mockGet.mock.calls[call][1] as Record<string, unknown>;
const ids = async (query = 'cruz') => (await searchRockPeople(query)).map((person) => person.id);

let logged: unknown[][];

beforeEach(() => {
  jest.resetAllMocks();
  mockSession.mockResolvedValue(manila);
  mockGet.mockResolvedValue([]);
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args));
  }
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a campus-limited editor', () => {
  it('asks Rock /People twice at most, never /People/Search', async () => {
    await searchRockPeople('  Cr  ');

    expect(mockGet).toHaveBeenCalledTimes(2);
    const shared = {
      $select: 'Id,FirstName,NickName,LastName,Email,PrimaryCampusId',
      $orderby: 'LastName,FirstName,Id',
      $top: 15,
    };
    expect(mockGet.mock.calls).toEqual([
      [
        '/People',
        {
          ...shared,
          $filter: `(PrimaryCampusId eq ${MNL}) and IsDeceased eq false and (startswith(FirstName, 'Cr') or startswith(NickName, 'Cr') or startswith(LastName, 'Cr'))`,
        },
        true,
      ],
      [
        '/People',
        {
          ...shared,
          $filter: `(PrimaryCampusId eq ${MNL}) and IsDeceased eq false and (substringof('Cr', FirstName) or substringof('Cr', NickName) or substringof('Cr', LastName))`,
        },
        true,
      ],
    ]);
  });

  it('matches every typed word, four at most, with quotes escaped', async () => {
    await searchRockPeople("O'Na  dela\tcruz santos ignored");

    for (const call of [0, 1]) {
      const filter = String(params(call).$filter);
      for (const word of ["O''Na", 'dela', 'cruz', 'santos']) {
        expect(filter.split(`'${word}'`)).toHaveLength(4);
      }
      expect(filter).not.toContain('ignored');
      expect(filter.split(') and (')).toHaveLength(4);
    }
  });

  it('splits "Last, First" input into both names, and asks nothing for commas alone', async () => {
    await searchRockPeople('Testcruz, Ana');
    expect(params(0).$filter).toContain("startswith(LastName, 'Testcruz')) and (startswith(FirstName, 'Ana')");

    mockGet.mockClear();
    expect(await searchRockPeople(' ,, ')).toEqual([]);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('limits Rock to every editable campus', async () => {
    mockSession.mockResolvedValue(editor([ALL_CAMPUSES], ['MNL', 'BNE']));
    answers([row(1), row(2, { PrimaryCampusId: BNE }), row(3, { PrimaryCampusId: SEL })]);

    expect(await ids()).toEqual([1, 2]);
    expect(params(0).$filter).toContain(`(PrimaryCampusId eq ${MNL} or PrimaryCampusId eq ${BNE}) and `);
  });

  it('drops rows from a missing, null or other campus, whatever Rock returns', async () => {
    const stray = [
      row(2, { PrimaryCampusId: undefined }),
      row(3, { PrimaryCampusId: null }),
      row(4, { PrimaryCampusId: BNE }),
    ];
    answers([row(1), ...stray], [...stray, row(5)]);

    expect(await ids()).toEqual([1, 5]);
  });

  it('adds only new people from the contains query after the starts-with ones, up to 15', async () => {
    answers(rows(100, 10), [...rows(100, 10), ...rows(1, 5)]);
    expect(await ids()).toEqual([...rows(100, 10), ...rows(1, 5)].map((person) => person.Id));

    answers(rows(100, 10), rows(1, 15));
    expect(await ids()).toEqual([...rows(100, 10), ...rows(1, 5)].map((person) => person.Id));
  });

  it('makes one call when the starts-with query already gives 15', async () => {
    answers(rows(1, 15));

    expect(await ids()).toHaveLength(15);
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it('names a person by NickName, or FirstName without one, then LastName', async () => {
    answers([row(1, { NickName: 'Bong' }), row(2, { NickName: null }), row(3, { NickName: '', Email: null })]);

    expect(await searchRockPeople('cruz')).toEqual([
      { id: 1, name: 'Bong Testcruz', firstName: 'First1', lastName: 'Testcruz', email: 'p1@example.test' },
      { id: 2, name: 'First2 Testcruz', firstName: 'First2', lastName: 'Testcruz', email: 'p2@example.test' },
      { id: 3, name: 'First3 Testcruz', firstName: 'First3', lastName: 'Testcruz', email: '' },
    ]);
  });

  it('returns nobody and stops when the first query fails', async () => {
    answers(new Error("Rock API error: 400 near 'Zedname'"));

    expect(await searchRockPeople('Zedname')).toEqual([]);
    expect(mockGet).toHaveBeenCalledTimes(1);
    // Exact arguments: an Error object would carry the searched name in its message.
    expect(logged).toEqual([['Campus person search failed:', 'status unknown']]);
  });

  it('keeps the first people when only the contains query fails', async () => {
    answers([row(1)], Object.assign(new Error("Rock API error: 500 near 'Zedname'"), { status: 500 }));

    expect(await ids('Zedname')).toEqual([1]);
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet.mock.calls.map(([url]) => url)).toEqual(['/People', '/People']);
    expect(logged).toEqual([['Campus person contains-search failed:', 'status 500']]);
  });

  it.each([null, {}, 'Error page'])('returns nobody when Rock answers %p', async (answer) => {
    mockGet.mockResolvedValue(answer);

    expect(await searchRockPeople('cruz')).toEqual([]);
  });

  it('keeps its scope when called with extra arguments', async () => {
    const call = searchRockPeople as unknown as (...args: unknown[]) => Promise<unknown>;
    await call('cruz', BNE, { campusIds: [BNE], scope: ALL_CAMPUSES });

    expect(mockGet.mock.calls.map(([url]) => url)).toEqual(['/People', '/People']);
    for (const n of [0, 1]) expect(params(n).$filter).toContain(`(PrimaryCampusId eq ${MNL}) and `);
  });

  it.each([undefined, null, 42, ['cruz'], { trim: () => 'cruz' }])('ignores the non-string query %p', async (query) => {
    const call = searchRockPeople as unknown as (value: unknown) => Promise<unknown>;

    await expect(call(query)).resolves.toEqual([]);
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe('a session with no editable campus', () => {
  it.each([
    ['a viewer', { rolesMap: { viewer: ['7001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } }],
    ['an editor with an empty edit scope', editor(['MNL'], [])],
    ['an editor whose home campus is unknown', { ...editor(['MNL'], ['MNL']), contact: { campusId: null } }],
    ['no session', null],
  ])('gives %s nobody without calling Rock', async (_label, principal) => {
    mockSession.mockResolvedValue(principal as any);

    expect(await searchRockPeople('cruz')).toEqual([]);
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe('a Global editor', () => {
  beforeEach(() => {
    mockSession.mockResolvedValue(global);
  });

  it('gets /People/Search in its own order, any campus', async () => {
    answers([
      { Id: 9, Name: 'Zed Testcruz', FirstName: 'Zedrick', LastName: 'Testcruz', Email: 'z@example.test' },
      { PersonId: 4, FirstName: 'Abe', LastName: 'Testcruz' },
    ]);

    expect(await searchRockPeople(' cruz ')).toEqual([
      { id: 9, name: 'Zed Testcruz', firstName: 'Zedrick', lastName: 'Testcruz', email: 'z@example.test' },
      { id: 4, name: 'Abe Testcruz', firstName: 'Abe', lastName: 'Testcruz', email: '' },
    ]);
    expect(mockGet.mock.calls).toEqual([['/People/Search', { name: 'cruz' }, true]]);
  });

  it.each([
    ['is empty', [], []],
    ['fails', new Error("Rock API error: 500 near 'O'Zed'"), [['Rock /People/Search failed, falling back to OData:', 'status unknown']]],
  ])('falls back to OData when /People/Search %s', async (_label, first, expectedLog) => {
    answers(first, [{ Id: 2, FirstName: 'Abe', LastName: 'Testcruz', Email: 'a@example.test' }]);

    expect(await searchRockPeople("O'Zed")).toEqual([
      { id: 2, name: 'Abe Testcruz', firstName: 'Abe', lastName: 'Testcruz', email: 'a@example.test' },
    ]);
    expect(mockGet.mock.calls).toEqual([
      ['/People/Search', { name: "O'Zed" }, true],
      [
        '/People',
        {
          $filter: "substringof('O''Zed', FirstName) or substringof('O''Zed', LastName)",
          $select: 'Id,FirstName,LastName,Email',
          $top: 15,
          $orderby: 'Id',
        },
        true,
      ],
    ]);
    expect(logged).toEqual(expectedLog);
  });

  it('returns nobody without logging the name when both calls fail', async () => {
    mockGet.mockRejectedValue(new Error("Rock API error: 500 near 'Zedname'"));

    expect(await searchRockPeople('Zedname')).toEqual([]);
    expect(logged).toEqual([
      ['Rock /People/Search failed, falling back to OData:', 'status unknown'],
      ['Error searching Rock people:', 'status unknown'],
    ]);
  });
});

describe('whether the search could be read', () => {
  const down = () => new Error('down');
  const nameless = { PersonId: 4, FirstName: 'Abe', LastName: 'Testcruz' };

  it.each([
    ['nobody found', manila, [[], []], 0, false],
    ['the first query failed', manila, [down()], 0, true],
    ['the second failed', manila, [[row(1)], down()], 1, true],
    ['the second answered nothing', manila, [[], null], 0, true],
    ['the first answered nothing, the second people', manila, [null, [row(1)]], 1, false],
    ['nobody found anywhere', global, [[], []], 0, false],
    ['people of the search', global, [[nameless]], 1, false],
    ['the search failed, the names found nobody', global, [down(), []], 0, true],
    ['the names failed', global, [[], down()], 0, true],
    ['the names answered nothing', global, [[], null], 0, true],
  ])('%s', async (_label, session, list, count, unread) => {
    mockSession.mockResolvedValue(session as any);
    answers(...(list as unknown[]));
    const found = await findRockPeople('cruz');
    expect([found.people.length, found.unread]).toEqual([count, unread]);
  });

  it('is not in doubt for someone who may search nobody, and is when the session fails', async () => {
    mockSession.mockResolvedValue({ rolesMap: { viewer: ['7001'] } } as any);
    expect(await findRockPeople('cruz')).toEqual({ people: [], unread: false });
    mockSession.mockRejectedValue(down());
    expect(await findRockPeople('cruz')).toEqual({ people: [], unread: true });
  });
});
