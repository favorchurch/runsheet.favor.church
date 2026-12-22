import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { PREACHER_NOTES_BINARY_FILE_TYPE_GUID, PREACHER_NOTES_MAX_BYTES } from '@/lib/preacherNotes';
import {
  fetchRockBinaryFile,
  fetchRockContent,
  uploadRockBinaryFile,
} from '@/server-actions/internal/rockContentUpload';
import {
  getPreacherNotesAttributeValue,
  mutatePreacherNotesAttribute,
  setPreacherNotesAttributeValue,
} from '@/server-actions/internal/rockPreacherNotesAttribute';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { DELETE as deleteNote, GET as getList } from './route';
import { POST as postUpload } from './upload/route';
import { GET as getFile } from './file/route';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({
  getRockSession: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockDelete: jest.fn(),
  rockGet: jest.fn(),
  rockPatch: jest.fn(),
  rockPost: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockContentUpload', () => ({
  fetchRockBinaryFile: jest.fn(),
  fetchRockContent: jest.fn(),
  uploadRockBinaryFile: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockPreacherNotesAttribute', () => ({
  getPreacherNotesAttributeValue: jest.fn(),
  setPreacherNotesAttributeValue: jest.fn(),
  mutatePreacherNotesAttribute: jest.fn(async (chId: number, mutate: any) => {
    const { getPreacherNotesAttributeValue, setPreacherNotesAttributeValue } =
      jest.requireMock('@/server-actions/internal/rockPreacherNotesAttribute') as any;
    const current = await getPreacherNotesAttributeValue(chId);
    const updated = await mutate(current);
    return setPreacherNotesAttributeValue(chId, updated);
  }),
}));

const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);
const BINARY_GUID = 'a1b2c3d4-0000-4000-8000-0123456789ab';
const mockUploadRockBinaryFile = jest.mocked(uploadRockBinaryFile);
const mockFetchRockBinaryFile = jest.mocked(fetchRockBinaryFile);
const mockFetchRockContent = jest.mocked(fetchRockContent);
const mockGetAttributeValue = jest.mocked(getPreacherNotesAttributeValue);
const mockSetAttributeValue = jest.mocked(setPreacherNotesAttributeValue);
const mockMutateAttribute = jest.mocked(mutatePreacherNotesAttribute);

function session(campus: 'MNL' | 'BNE', editor: boolean) {
  return {
    rolesMap: editor ? { editor: ['7001'], viewer: ['7001'] } : { viewer: ['7001'] },
    access: { runsheetCampuses: [campus], runsheetEditCampuses: editor ? [campus] : [] },
  } as any;
}

function expectNoRockStorageOrAttributeCalls() {
  expect(mockUploadRockBinaryFile).not.toHaveBeenCalled();
  expect(mockFetchRockContent).not.toHaveBeenCalled();
  expect(mockFetchRockBinaryFile).not.toHaveBeenCalled();
  expect(mockGetAttributeValue).not.toHaveBeenCalled();
  expect(mockSetAttributeValue).not.toHaveBeenCalled();
  expect(mockMutateAttribute).not.toHaveBeenCalled();
}

function createPdfFile(name: string, content = '%PDF-1.4 sample content', type = 'application/pdf'): File {
  const blob = new Blob([content], { type });
  return new File([blob], name, { type });
}

describe('runsheet-notes route handlers access and validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockRockGet.mockImplementation(async (url: string) => {
      if (url.startsWith('/ContentChannels/')) {
        return { Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 };
      }
      return [];
    });
    mockGetAttributeValue.mockResolvedValue([]);
  });

  describe('access denial (non-editor and cross-campus editor)', () => {
    const validPath = 'PreacherNotes/MNL/42/deadbeef/notes.pdf';

    it.each([
      ['non-editor (viewer)', session('MNL', false)],
      ['cross-campus editor', session('BNE', true)],
    ])('denies %s on upload route before calling Rock storage or attributes', async (_label, s) => {
      mockGetRockSession.mockResolvedValue(s);

      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(_label === 'cross-campus editor' ? 404 : 403);
      expectNoRockStorageOrAttributeCalls();
    });

    it.each([
      ['non-editor (viewer)', session('MNL', false)],
      ['cross-campus editor', session('BNE', true)],
    ])('denies %s on file route before calling Rock storage or attributes', async (_label, s) => {
      mockGetRockSession.mockResolvedValue(s);

      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(validPath)}`);
      const response = await getFile(request);

      expect(response.status).toBe(_label === 'cross-campus editor' ? 404 : 403);
      expectNoRockStorageOrAttributeCalls();
    });

    it.each([
      ['non-editor (viewer)', session('MNL', false)],
      ['cross-campus editor', session('BNE', true)],
    ])('denies %s on list route before calling Rock attributes', async (_label, s) => {
      mockGetRockSession.mockResolvedValue(s);

      const request = new Request('http://localhost:8000/api/runsheet-notes?channelId=42');
      const response = await getList(request);

      expect(response.status).toBe(_label === 'cross-campus editor' ? 404 : 403);
      expect(mockGetAttributeValue).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['list', (id: number) => getList(new Request(`http://localhost/api/runsheet-notes?channelId=${id}`))],
    ['delete', (id: number) => deleteNote(new Request(`http://localhost/api/runsheet-notes?channelId=${id}&path=BinaryFile%2Fabc`, { method: 'DELETE' }))],
    ['upload', (id: number) => postUpload(new Request(`http://localhost/api/runsheet-notes/upload?channelId=${id}`, { method: 'POST' }))],
    ['file', (id: number) => getFile(new Request(`http://localhost/api/runsheet-notes/file?channelId=${id}&path=BinaryFile%2Fabc`))],
  ])('%s gives identical missing and cross-campus responses', async (_name, handler) => {
    mockGetRockSession.mockResolvedValue(session('BNE', true));
    mockRockGet.mockImplementation(async (url: string) => {
      if (url === '/ContentChannels/41') throw new Error('Rock API error: 404 Not Found');
      return { Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 };
    });
    const missing = await handler(41);
    const crossCampus = await handler(42);
    expect(missing.status).toBe(404);
    expect(crossCampus.status).toBe(missing.status);
    expect(await crossCampus.text()).toBe(await missing.text());
    expect(Array.from(crossCampus.headers.entries())).toEqual(Array.from(missing.headers.entries()));
    expectNoRockStorageOrAttributeCalls();
  });

  it.each([
    ['list', (r: Request) => getList(r), 'GET', '/api/runsheet-notes'],
    ['delete', (r: Request) => deleteNote(r), 'DELETE', '/api/runsheet-notes'],
    ['upload', (r: Request) => postUpload(r), 'POST', '/api/runsheet-notes/upload'],
    ['file', (r: Request) => getFile(r), 'GET', '/api/runsheet-notes/file'],
  ])('%s denies view-only campus and lookup failures with 403', async (_name, handler, method, path) => {
    const viewOnly = { ...session('MNL', true), access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['BNE'] } };
    for (const lookupFails of [false, true]) {
      mockGetRockSession.mockResolvedValue(lookupFails ? session('MNL', true) : viewOnly);
      mockRockGet.mockImplementation(async () => {
        if (lookupFails) throw new Error('network failure');
        return { Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 };
      });
      const request = new Request(`http://localhost${path}?channelId=42&path=BinaryFile%2Fabc`, { method });
      const formData = jest.spyOn(request, 'formData');
      const response = await handler(request);
      expect(response.status).toBe(403);
      expect(formData).not.toHaveBeenCalled();
      expectNoRockStorageOrAttributeCalls();
    }
  });

  describe('remove route', () => {
    const path = 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000aa';
    const keep = { name: 'Keep.pdf', path: 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000bb' };
    const del = (query: string) => deleteNote(new Request(`http://localhost:8000/api/runsheet-notes?${query}`, { method: 'DELETE' }));

    it.each([
      ['non-editor (viewer)', session('MNL', false)],
      ['cross-campus editor', session('BNE', true)],
    ])('denies %s before touching the note list', async (_label, s) => {
      mockGetRockSession.mockResolvedValue(s);
      const response = await del(`channelId=42&path=${encodeURIComponent(path)}`);
      expect(response.status).toBe(_label === 'cross-campus editor' ? 404 : 403);
      expectNoRockStorageOrAttributeCalls();
    });

    it('denies a caller with no session with 401', async () => {
      mockGetRockSession.mockRejectedValue(new Error('no session'));
      const response = await del(`channelId=42&path=${encodeURIComponent(path)}`);
      expect(response.status).toBe(401);
      expectNoRockStorageOrAttributeCalls();
    });

    it.each([
      ['a missing channel id', `path=${encodeURIComponent(path)}`],
      ['a bad channel id', `channelId=abc&path=${encodeURIComponent(path)}`],
      ['a missing path', 'channelId=42'],
    ])('rejects %s with 400', async (_label, query) => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const response = await del(query);
      expect(response.status).toBe(400);
      expect(mockMutateAttribute).not.toHaveBeenCalled();
    });

    it('lets an editor take the note off this service and leaves the stored file alone', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const stored = [{ name: 'Gone.pdf', path }, keep];
      mockGetAttributeValue.mockResolvedValue(stored);
      mockSetAttributeValue.mockImplementation(async (_id: number, notes: any) => notes);

      const response = await del(`channelId=42&path=${encodeURIComponent(path)}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true, notes: [keep] });
      expect(mockSetAttributeValue).toHaveBeenCalledWith(42, [keep]);
      // The BinaryFile itself is never deleted.
      expect((jest.requireMock('@/server-actions/internal/rockFetch') as any).rockDelete).not.toHaveBeenCalled();
    });
  });

  describe('cross-campus denial is indistinguishable from a missing runsheet', () => {
    const validPath = 'PreacherNotes/MNL/42/deadbeef/notes.pdf';

    function uploadRequest() {
      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));
      return new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });
    }

    const routes: Array<[string, () => Promise<Response>]> = [
      ['list', () => getList(new Request('http://localhost:8000/api/runsheet-notes?channelId=42'))],
      ['upload', () => postUpload(uploadRequest())],
      [
        'file',
        () => getFile(new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(validPath)}`)),
      ],
    ];

    async function snapshot(response: Response) {
      return { status: response.status, body: await response.text() };
    }

    it.each(routes)('%s route answers a BNE editor on an MNL runsheet exactly like a missing id', async (_label, call) => {
      mockGetRockSession.mockResolvedValue(session('BNE', true));
      const crossCampus = await snapshot(await call());

      mockRockGet.mockRejectedValue(new Error('Rock API error: 404 '));
      const missing = await snapshot(await call());

      expect(crossCampus).toEqual(missing);
      expect(crossCampus.body).not.toMatch(/MNL|BNE|campus|August/i);
      expectNoRockStorageOrAttributeCalls();
    });

    it.each(routes)('%s route keeps the campus denial for a caller who can view but not edit', async (_label, call) => {
      // MNL home campus: views the MNL runsheet but edits only BNE.
      mockGetRockSession.mockResolvedValue({
        contact: { campusId: 1 },
        rolesMap: { editor: ['7001'], viewer: ['7001'] },
        access: { runsheetCampuses: ['MNL', 'BNE'], runsheetEditCampuses: ['BNE'] },
      } as any);

      const response = await call();

      expect(response.status).toBe(403);
      expect((await response.json()).error).toBe('You are not authorized for this runsheet campus.');
      expectNoRockStorageOrAttributeCalls();
    });
  });

  describe('unauthenticated caller (no Auth0 session)', () => {
    const validPath = 'PreacherNotes/MNL/42/deadbeef/notes.pdf';

    beforeEach(() => {
      mockGetRockSession.mockRejectedValue(new Error('FORBIDDEN'));
    });

    it('denies unauthenticated caller on upload route with 401', async () => {
      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));
      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(401);
      const json = await response.json();
      expect(json.error).toMatch(/Authentication required|Unauthorized/i);
      expectNoRockStorageOrAttributeCalls();
    });

    it('denies unauthenticated caller on file route with 401', async () => {
      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(validPath)}`);
      const response = await getFile(request);

      expect(response.status).toBe(401);
      const json = await response.json();
      expect(json.error).toMatch(/Authentication required|Unauthorized/i);
      expectNoRockStorageOrAttributeCalls();
    });

    it('denies unauthenticated caller on list route with 401', async () => {
      const request = new Request('http://localhost:8000/api/runsheet-notes?channelId=42');
      const response = await getList(request);

      expect(response.status).toBe(401);
      const json = await response.json();
      expect(json.error).toMatch(/Authentication required|Unauthorized/i);
      expect(mockGetAttributeValue).not.toHaveBeenCalled();
    });
  });

  describe('upload route validation and handling', () => {
    it('rejects upload when channelId is missing from query string with 400', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));

      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error).toContain('Invalid channel id');
      expectNoRockStorageOrAttributeCalls();
    });

    it('rejects non-PDF MIME type with 400', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));

      const formData = new FormData();
      formData.append('file', createPdfFile('image.png', 'fake image bytes', 'image/png'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error).toContain('Only PDF files');
      expect(mockUploadRockBinaryFile).not.toHaveBeenCalled();
    });

    it('rejects files exceeding PREACHER_NOTES_MAX_BYTES with 413', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));

      const largeBuffer = new Uint8Array(PREACHER_NOTES_MAX_BYTES + 10);
      largeBuffer.set([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
      const largeFile = new File([largeBuffer], 'large.pdf', { type: 'application/pdf' });

      const formData = new FormData();
      formData.append('file', largeFile);

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(413);
      expect(mockUploadRockBinaryFile).not.toHaveBeenCalled();
    });

    it('rejects non-PDF magic bytes with 400', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));

      const formData = new FormData();
      formData.append('file', createPdfFile('corrupt.pdf', 'NOT_A_PDF_CONTENT', 'application/pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error).toContain('magic bytes');
      expect(mockUploadRockBinaryFile).not.toHaveBeenCalled();
    });

    it('successfully uploads valid PDF, updates attribute list, and returns new list', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const returnedPath = `BinaryFile/${BINARY_GUID}`;
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 7, guid: BINARY_GUID });
      mockGetAttributeValue.mockResolvedValueOnce([]);
      mockSetAttributeValue.mockImplementation(async (_chId, notes) => notes as any);

      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(200);

      const json = await response.json();
      expect(json.success).toBe(true);
      expect(json.notes).toHaveLength(1);
      expect(json.notes[0].name).toBe('2026-08-16 10AM notes.pdf');
      expect(json.notes[0].path).toBe(returnedPath);

      expect(mockUploadRockBinaryFile).toHaveBeenCalledTimes(1);
      expect(mockUploadRockBinaryFile).toHaveBeenCalledWith(
        PREACHER_NOTES_BINARY_FILE_TYPE_GUID,
        expect.anything(),
        '2026-08-16 10AM notes.pdf',
      );
      expect(mockSetAttributeValue).toHaveBeenCalledTimes(1);
    });

    it('names the stored file after the service date and time and sanitizes the original name', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const returnedPath = `BinaryFile/${BINARY_GUID}`;
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 7, guid: BINARY_GUID });
      mockGetAttributeValue.mockResolvedValueOnce([]);
      mockSetAttributeValue.mockImplementation(async (_chId, notes) => notes as any);

      const formData = new FormData();
      formData.append('file', createPdfFile('Sermon..pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(200);
      expect(mockUploadRockBinaryFile).toHaveBeenCalledWith(
        PREACHER_NOTES_BINARY_FILE_TYPE_GUID,
        expect.anything(),
        '2026-08-16 10AM Sermon.pdf',
      );

      const json = await response.json();
      expect(json.notes[0].name).toBe('2026-08-16 10AM Sermon.pdf');
      expect(json.notes[0].path).toBe(returnedPath);
    });

    it('uploads a repeated file name as its own BinaryFile without renaming it', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 8, guid: BINARY_GUID });
      mockGetAttributeValue.mockResolvedValue([
        { name: '2026-08-16 10AM notes.pdf', path: 'BinaryFile/00000000-0000-4000-8000-000000000001' },
      ]);
      mockSetAttributeValue.mockImplementation(async (_chId, notes) => notes as any);

      const formData = new FormData();
      formData.append('file', createPdfFile('notes'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(200);
      expect(mockUploadRockBinaryFile.mock.calls.map((call: any[]) => call[2])).toEqual([
        '2026-08-16 10AM notes.pdf',
      ]);

      const json = await response.json();
      expect(json.notes).toHaveLength(2);
      expect(json.notes[1].path).toBe(`BinaryFile/${BINARY_GUID}`);
    });

    it('returns 500 and does not link note if returned path fails isValidNotePath', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      // Rock returned a Guid that does not form a valid note path
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 7, guid: 'not-a-guid' });

      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(500);

      const json = await response.json();
      expect(json.error).toBe('The file reached Rock but was not linked to the runsheet.');
      expect(mockSetAttributeValue).not.toHaveBeenCalled();
    });

    it('returns 500 stating file reached Rock but was not linked if attribute read throws after upload', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 7, guid: BINARY_GUID });
      mockGetAttributeValue.mockResolvedValueOnce([]); // pre-check before upload succeeds
      mockGetAttributeValue.mockRejectedValueOnce(new Error('Rock attribute read failed')); // read inside mutate throws after upload

      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(500);

      const json = await response.json();
      expect(json.error).toBe('The file reached Rock but was not linked to the runsheet.');
    });

    it('returns 500 stating file reached Rock but was not linked if attribute save throws', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 7, guid: BINARY_GUID });
      mockGetAttributeValue.mockResolvedValueOnce([]);
      mockSetAttributeValue.mockRejectedValueOnce(new Error('Rock attribute write failed'));

      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(500);

      const json = await response.json();
      expect(json.error).toBe('The file reached Rock but was not linked to the runsheet.');
    });

    it('rejects upload when runsheet already has 10 notes with 400 before sending to Rock', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const tenNotes = Array.from({ length: 10 }, (_, i) => ({
        name: `note_${i}.pdf`,
        path: `PreacherNotes/MNL/42/deadbeef${i}/note_${i}.pdf`,
      }));
      mockGetAttributeValue.mockResolvedValueOnce(tenNotes);

      const formData = new FormData();
      formData.append('file', createPdfFile('note_11.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);

      const json = await response.json();
      expect(json.error).toBe('A runsheet can hold up to 10 Preacher Notes PDFs');
      expect(mockUploadRockBinaryFile).not.toHaveBeenCalled();
    });

    it('rejects upload with 400 and clear message when note list with long ASCII names exceeds query string budget before sending to Rock', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      // 9 notes with long names
      const longAsciiNotes = Array.from({ length: 9 }, (_, i) => ({
        name: `long_preacher_note_title_segment_${i}_${'a'.repeat(45)}.pdf`,
        path: `PreacherNotes/MNL/42/deadbeef${i}/note_${i}.pdf`,
      }));
      mockGetAttributeValue.mockResolvedValueOnce(longAsciiNotes);

      const formData = new FormData();
      formData.append('file', createPdfFile(`another_long_preacher_note_${'b'.repeat(45)}.pdf`));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);

      const json = await response.json();
      expect(json.error).toBe('Too many or too long Preacher Notes names; unlink one or shorten file names');
      expect(mockUploadRockBinaryFile).not.toHaveBeenCalled();
    });

    it('rejects upload with 400 and clear message when note list with Korean names exceeds query string budget before sending to Rock', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      // Korean characters encode at 9 characters each in URLSearchParams (%XX%XX%XX)
      // 6 notes with 25 Korean characters each exceed the 1800-char budget
      const koreanNotes = Array.from({ length: 6 }, (_, i) => ({
        name: `주일설교_${'가'.repeat(25)}_${i}.pdf`,
        path: `PreacherNotes/SEL/42/deadbeef${i}/note_${i}.pdf`,
      }));
      mockGetAttributeValue.mockResolvedValueOnce(koreanNotes);

      const formData = new FormData();
      formData.append('file', createPdfFile(`새로운노트_${'나'.repeat(25)}.pdf`));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);

      const json = await response.json();
      expect(json.error).toBe('Too many or too long Preacher Notes names; unlink one or shorten file names');
      expect(mockUploadRockBinaryFile).not.toHaveBeenCalled();
    });

    it('returns 400 "A runsheet can hold up to 10 Preacher Notes PDFs" when runsheet list reaches 10 between pre-check and mutate', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 7, guid: BINARY_GUID });

      const nineNotes = Array.from({ length: 9 }, (_, i) => ({
        name: `note_${i}.pdf`,
        path: `PreacherNotes/MNL/42/deadbeef${i}/note_${i}.pdf`,
      }));
      const tenNotes = Array.from({ length: 10 }, (_, i) => ({
        name: `note_${i}.pdf`,
        path: `PreacherNotes/MNL/42/deadbeef${i}/note_${i}.pdf`,
      }));

      // Fast-path pre-check sees 9 notes (allowed)
      mockGetAttributeValue.mockResolvedValueOnce(nineNotes);
      // Inside mutate callback, concurrent upload has completed so runsheet now has 10 notes
      mockGetAttributeValue.mockResolvedValueOnce(tenNotes);

      const formData = new FormData();
      formData.append('file', createPdfFile('notes.pdf'));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);

      const json = await response.json();
      expect(json.error).toBe('A runsheet can hold up to 10 Preacher Notes PDFs');
      expect(mockUploadRockBinaryFile).toHaveBeenCalledTimes(1);
      // setPreacherNotesAttributeValue was not called because mutate callback threw
      expect(mockSetAttributeValue).not.toHaveBeenCalled();
    });

    it('returns 400 "Too many or too long Preacher Notes names..." when query string budget is exceeded between pre-check and mutate', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      mockUploadRockBinaryFile.mockResolvedValueOnce({ id: 7, guid: BINARY_GUID });

      // Fast-path sees empty list
      mockGetAttributeValue.mockResolvedValueOnce([]);
      // Inside mutate, concurrent writes filled up notes with Korean names
      const koreanNotes = Array.from({ length: 6 }, (_, i) => ({
        name: `주일설교_${'가'.repeat(25)}_${i}.pdf`,
        path: `PreacherNotes/SEL/42/deadbeef${i}/note_${i}.pdf`,
      }));
      mockGetAttributeValue.mockResolvedValueOnce(koreanNotes);

      const formData = new FormData();
      formData.append('file', createPdfFile(`새로운노트_${'나'.repeat(25)}.pdf`));

      const request = new Request('http://localhost:8000/api/runsheet-notes/upload?channelId=42', {
        method: 'POST',
        body: formData,
      });

      const response = await postUpload(request);
      expect(response.status).toBe(400);

      const json = await response.json();
      expect(json.error).toBe('Too many or too long Preacher Notes names; unlink one or shorten file names');
      expect(mockUploadRockBinaryFile).toHaveBeenCalledTimes(1);
      expect(mockSetAttributeValue).not.toHaveBeenCalled();
    });
  });

  describe('file route validation and streaming', () => {
    it('rejects invalid note path with 400', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));

      const request = new Request('http://localhost:8000/api/runsheet-notes/file?channelId=42&path=../etc/passwd.pdf');
      const response = await getFile(request);

      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error).toContain('Invalid note path');
      expect(mockFetchRockContent).not.toHaveBeenCalled();
    });

    it('rejects path not in saved channel list with 404', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      mockGetAttributeValue.mockResolvedValueOnce([]); // empty saved list

      const validLookingPath = 'PreacherNotes/MNL/42/deadbeef/other.pdf';
      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(validLookingPath)}`);
      const response = await getFile(request);

      expect(response.status).toBe(404);
      expect(mockFetchRockContent).not.toHaveBeenCalled();
    });

    it('streams PDF from Rock with private cache control and safe filename disposition', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const targetPath = 'PreacherNotes/MNL/42/deadbeef/notes.pdf';

      mockGetAttributeValue.mockResolvedValueOnce([
        { name: 'Sermon "Quote" Notes.pdf', path: targetPath },
      ]);

      const mockStream = new ReadableStream();
      mockFetchRockContent.mockResolvedValueOnce(
        new Response(mockStream, {
          status: 200,
          headers: { 'Content-Length': '2048' },
        }),
      );

      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(targetPath)}`);
      const response = await getFile(request);

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      expect(response.headers.get('Content-Disposition')).toBe(
        'inline; filename="Sermon _Quote_ Notes.pdf"; filename*=UTF-8\'\'Sermon%20%22Quote%22%20Notes.pdf',
      );
      expect(response.headers.get('Content-Length')).toBe('2048');
    });

    it('streams a BinaryFile note through GetFile and leaves the Content folder alone', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const targetPath = `BinaryFile/${BINARY_GUID}`;
      mockGetAttributeValue.mockResolvedValueOnce([{ name: 'notes.pdf', path: targetPath }]);
      mockFetchRockBinaryFile.mockResolvedValueOnce(
        new Response(new ReadableStream(), { status: 200, headers: { 'Content-Length': '512' } }),
      );

      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(targetPath)}`);
      const response = await getFile(request);

      expect(response.status).toBe(200);
      expect(mockFetchRockBinaryFile).toHaveBeenCalledWith(BINARY_GUID);
      expect(mockFetchRockContent).not.toHaveBeenCalled();
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
      expect(response.headers.get('Content-Length')).toBe('512');
    });

    it('rejects a BinaryFile path that is not in the runsheet saved list', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      mockGetAttributeValue.mockResolvedValueOnce([
        { name: 'notes.pdf', path: 'BinaryFile/00000000-0000-4000-8000-000000000001' },
      ]);

      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(`BinaryFile/${BINARY_GUID}`)}`);
      const response = await getFile(request);

      expect(response.status).toBe(404);
      expect(mockFetchRockBinaryFile).not.toHaveBeenCalled();
    });

    it('sets attachment disposition when download=true or download=1', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const targetPath = 'PreacherNotes/MNL/42/deadbeef/notes.pdf';

      mockGetAttributeValue.mockResolvedValue([
        { name: 'notes.pdf', path: targetPath },
      ]);

      mockFetchRockContent.mockResolvedValue(
        new Response(new ReadableStream(), {
          status: 200,
        }),
      );

      const requestTrue = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(targetPath)}&download=true`);
      const responseTrue = await getFile(requestTrue);

      expect(responseTrue.status).toBe(200);
      expect(responseTrue.headers.get('Content-Disposition')).toBe(
        'attachment; filename="notes.pdf"; filename*=UTF-8\'\'notes.pdf',
      );

      const requestOne = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(targetPath)}&download=1`);
      const responseOne = await getFile(requestOne);

      expect(responseOne.status).toBe(200);
      expect(responseOne.headers.get('Content-Disposition')).toBe(
        'attachment; filename="notes.pdf"; filename*=UTF-8\'\'notes.pdf',
      );
    });

    it('sets X-Content-Type-Options: nosniff and omits Content-Length when response is encoded', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const targetPath = 'PreacherNotes/MNL/42/deadbeef/notes.pdf';

      mockGetAttributeValue.mockResolvedValueOnce([
        { name: 'notes.pdf', path: targetPath },
      ]);

      mockFetchRockContent.mockResolvedValueOnce(
        new Response(new ReadableStream(), {
          status: 200,
          headers: {
            'Content-Length': '1024',
            'Content-Encoding': 'gzip',
          },
        }),
      );

      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(targetPath)}`);
      const response = await getFile(request);

      expect(response.status).toBe(200);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Content-Length')).toBeNull();
    });

    it('handles non-Latin note filenames safely in Content-Disposition', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const targetPath = 'PreacherNotes/SEL/42/deadbeef/notes.pdf';
      const koreanName = '설교 노트.pdf';

      mockGetAttributeValue.mockResolvedValueOnce([
        { name: koreanName, path: targetPath },
      ]);

      mockFetchRockContent.mockResolvedValueOnce(
        new Response(new ReadableStream(), { status: 200 }),
      );

      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(targetPath)}`);
      const response = await getFile(request);

      expect(response.status).toBe(200);
      const disposition = response.headers.get('Content-Disposition');
      expect(disposition).toContain('inline;');
      expect(disposition).toContain('filename="__ __.pdf"');
      expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent(koreanName)}`);
      // Header value must be ASCII (ByteString)
      expect(/^[\x20-\x7E]+$/.test(disposition!)).toBe(true);
    });

    it('ensures Content-Disposition filename ends in .pdf when stored note name has no extension', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', true));
      const targetPath = 'PreacherNotes/MNL/42/deadbeef/notes.pdf';
      mockGetAttributeValue.mockResolvedValueOnce([
        { name: 'Sermon Outline', path: targetPath },
      ]);
      mockFetchRockContent.mockResolvedValueOnce(
        new Response(new ReadableStream(), { status: 200 }),
      );

      const request = new Request(`http://localhost:8000/api/runsheet-notes/file?channelId=42&path=${encodeURIComponent(targetPath)}&download=true`);
      const response = await getFile(request);

      expect(response.status).toBe(200);
      const disposition = response.headers.get('Content-Disposition');
      expect(disposition).toBe('attachment; filename="Sermon Outline.pdf"; filename*=UTF-8\'\'Sermon%20Outline.pdf');
    });
  });
});
