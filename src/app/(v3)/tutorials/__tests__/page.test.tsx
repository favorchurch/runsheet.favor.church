import type { ReactElement } from 'react';
import type { TutorialsScreenProps } from '@/v3/tutorials/TutorialsScreen';
import TutorialsPage from '../page';

const mockUser = jest.fn();
const mockScope = jest.fn();
const mockCanEdit = jest.fn();
const mockFor = jest.fn();
jest.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: (returnTo: string) => mockUser(returnTo) }));
jest.mock('@/v3/roster/loadRoster', () => ({ loadLeaderScope: () => mockScope() }));
jest.mock('@/lib/permissions', () => ({ canUserEditRunsheet: () => mockCanEdit() }));
jest.mock('@/lib/v3/tutorials/manifest', () => ({ tutorialsFor: (can: unknown) => mockFor(can) }));
jest.mock('@/v3/roster/leader/leader.css', () => ({}));
jest.mock('@/v3/tutorials/tutorials.css', () => ({}));
jest.mock('@/v3/tutorials/TutorialsScreen', () => ({ TutorialsScreen: () => null }));

const open = async (chapter?: string | string[]) => (await TutorialsPage({ searchParams: Promise.resolve({ chapter }) })) as ReactElement<TutorialsScreenProps>;
const before = process.env.TUTORIALS_ENABLED;

beforeEach(() => {
  process.env.TUTORIALS_ENABLED = 'true';
  mockUser.mockReset().mockResolvedValue({});
  mockScope.mockReset().mockResolvedValue({ ok: true, data: { teams: [] } });
  mockCanEdit.mockReset().mockReturnValue(false);
  mockFor.mockReset().mockReturnValue([]);
});
afterAll(() => {
  if (before === undefined) delete process.env.TUTORIALS_ENABLED;
  else process.env.TUTORIALS_ENABLED = before;
});

describe('/tutorials', () => {
  it('is not found while the flag is off, before anything is read', async () => {
    delete process.env.TUTORIALS_ENABLED;
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockUser).not.toHaveBeenCalled();
  });

  it('brings a signed-out person back to the chapter they asked for', async () => {
    const page = await open('follow-03 x');
    expect(mockUser).toHaveBeenCalledWith('/tutorials?chapter=follow-03%20x');
    expect(page.props.openChapter).toBe('follow-03 x');
    await open();
    expect(mockUser).toHaveBeenLastCalledWith('/tutorials');
  });

  it.each([
    ['a volunteer', { ok: true, data: { teams: [] } }, false, { roster: false, edit: false }],
    ['a team leader', { ok: true, data: { teams: [{}] } }, false, { roster: true, edit: false }],
    ['an editor', { ok: true, data: { teams: [] } }, true, { roster: false, edit: true }],
    ['someone Rock could not check', null, false, { roster: true, edit: false }],
  ])('asks for the tutorials of %s', async (_who, scope, canEdit, can) => {
    mockScope.mockResolvedValue(scope);
    mockCanEdit.mockReturnValue(canEdit);
    await open();
    expect(mockFor).toHaveBeenCalledWith(can);
  });
});
