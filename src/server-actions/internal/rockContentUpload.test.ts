import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  fetchRockBinaryFile,
  fetchRockContent,
  fetchRockContentStream,
  getRockRootUrl,
  uploadRockBinaryFile,
} from './rockContentUpload';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { ROCK_API_KEY, ROCK_API_URL } from '@/constants/server';

const mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as any).fetch = mockFetch;
});

describe('rockContentUpload', () => {
  describe('getRockRootUrl', () => {
    it('strips /api and trailing slashes from ROCK_API_URL', () => {
      const root = getRockRootUrl();
      expect(root).not.toMatch(/\/api\/?$/);
      expect(ROCK_API_URL).toContain('/api');
      expect(root).toBe(ROCK_API_URL.replace(/\/api\/?$/, ''));
    });
  });

  describe('uploadRockBinaryFile', () => {
    const TYPE_GUID = '7718c36e-16df-43df-b360-4faff63a4b82';
    const lookupOk = () =>
      new Response(JSON.stringify([{ Guid: 'A1B2C3D4-0000-4000-8000-0123456789AB' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    it('uploads nothing for a caller in the read lane', async () => {
      const caller = { personId: 1, personIds: [1] } as CallerSession;

      await expect(
        runAsCaller(caller, () => uploadRockBinaryFile(TYPE_GUID, Buffer.from('%PDF-1.4 test'), 'notes.pdf')),
      ).rejects.toThrow('Rock writes are not available on this path.');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('posts multipart to BinaryFiles/Upload with the key header, then resolves the Guid', async () => {
      mockFetch.mockResolvedValueOnce(new Response('42', { status: 201 }));
      mockFetch.mockResolvedValueOnce(lookupOk());

      const result = await uploadRockBinaryFile(TYPE_GUID, Buffer.from('%PDF-1.4 test'), 'notes.pdf');

      expect(result).toEqual({ id: 42, guid: 'a1b2c3d4-0000-4000-8000-0123456789ab' });
      expect(mockFetch).toHaveBeenCalledTimes(2);

      const [uploadUrl, uploadInit] = mockFetch.mock.calls[0];
      expect(uploadUrl).toBe(`${ROCK_API_URL.replace(/\/+$/, '')}/BinaryFiles/Upload?binaryFileTypeGuid=${TYPE_GUID}`);
      expect(uploadInit?.method).toBe('POST');
      expect((uploadInit?.headers as Record<string, string>)['Authorization-Token']).toBe(ROCK_API_KEY);
      expect(uploadInit?.signal).toBeDefined();
      const body = uploadInit?.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      const fileEntry = body.get('file') as File;
      expect(fileEntry.name).toBe('notes.pdf');
      expect(fileEntry.type).toBe('application/pdf');

      const [lookupUrl, lookupInit] = mockFetch.mock.calls[1];
      expect(String(lookupUrl)).toContain('/BinaryFiles?');
      const lookupParams = new URL(String(lookupUrl)).searchParams;
      expect(lookupParams.get('$filter')).toBe('Id eq 42');
      expect(lookupParams.get('$select')).toBe('Guid');
      expect((lookupInit?.headers as Record<string, string>)['Authorization-Token']).toBe(ROCK_API_KEY);
    });

    it('throws sanitized error on non-2xx without leaking token or raw body', async () => {
      const secretToken = ROCK_API_KEY || 'super-secret-rock-token';
      mockFetch.mockResolvedValueOnce(
        new Response('<html>Internal Rock stack trace with database password and token</html>', {
          status: 401,
          statusText: 'Unauthorized',
        }),
      );

      let caughtError: any;
      try {
        await uploadRockBinaryFile(TYPE_GUID, Buffer.from('%PDF-1.4 test'), 'notes.pdf');
      } catch (err: any) {
        caughtError = err;
      }

      expect(caughtError).toBeDefined();
      expect(caughtError.message).toMatch(/Rock upload failed with status 401: Unauthorized/);
      expect(caughtError.message).not.toContain(secretToken);
      expect(caughtError.message).not.toContain('stack trace');
      expect(caughtError.message).not.toContain('database password');
    });

    it('throws sanitized error on network error or timeout during upload', async () => {
      mockFetch.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

      await expect(uploadRockBinaryFile(TYPE_GUID, Buffer.from('%PDF-1.4 test'), 'notes.pdf')).rejects.toThrow(
        /Rock upload network error: The operation was aborted due to timeout/,
      );
    });

    it('throws when Rock does not answer with a BinaryFile id', async () => {
      mockFetch.mockResolvedValueOnce(new Response('not a number', { status: 201 }));

      await expect(uploadRockBinaryFile(TYPE_GUID, Buffer.from('%PDF-1.4 test'), 'notes.pdf')).rejects.toThrow(
        /missing BinaryFile id/,
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('throws when the Guid lookup returns no row or a bad Guid', async () => {
      mockFetch.mockResolvedValueOnce(new Response('42', { status: 201 }));
      mockFetch.mockResolvedValueOnce(new Response('[]', { status: 200 }));

      await expect(uploadRockBinaryFile(TYPE_GUID, Buffer.from('%PDF-1.4 test'), 'notes.pdf')).rejects.toThrow(
        /missing BinaryFile guid/,
      );
    });

    it('throws a sanitized error when the Guid lookup fails', async () => {
      mockFetch.mockResolvedValueOnce(new Response('42', { status: 201 }));
      mockFetch.mockResolvedValueOnce(new Response('secret detail', { status: 401, statusText: 'Unauthorized' }));

      const err: any = await uploadRockBinaryFile(TYPE_GUID, Buffer.from('%PDF-1.4 test'), 'notes.pdf').catch((e) => e);
      expect(err.message).toMatch(/Rock upload failed with status 401: Unauthorized/);
      expect(err.message).not.toContain('secret detail');
    });
  });

  describe('fetchRockBinaryFile', () => {
    it('refuses a 200 response that is not a PDF (a Rock error page)', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('<html>Rock - Error</html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
      );

      await expect(fetchRockBinaryFile('a1b2c3d4-0000-4000-8000-0123456789ab')).rejects.toThrow(
        /response is not a PDF/,
      );
    });

    it('fetches {ROCK_ROOT}/GetFile.ashx?guid= without the API key header', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('%PDF', { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
      );

      const response = await fetchRockBinaryFile('a1b2c3d4-0000-4000-8000-0123456789ab');

      expect(response.ok).toBe(true);
      const [url, init] = mockFetch.mock.calls[0];
      expect(url).toBe(`${getRockRootUrl()}/GetFile.ashx?guid=a1b2c3d4-0000-4000-8000-0123456789ab`);
      expect(init?.method).toBe('GET');
      expect(init?.headers).toBeUndefined();
      expect(init?.signal).toBeDefined();
    });

    it('throws sanitized error on non-2xx and on network error', async () => {
      mockFetch.mockResolvedValueOnce(new Response('Sensitive details', { status: 403, statusText: 'Forbidden' }));
      await expect(fetchRockBinaryFile('a1b2c3d4-0000-4000-8000-0123456789ab')).rejects.toThrow(/Rock fetch failed with status 403: Forbidden/);

      mockFetch.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      await expect(fetchRockBinaryFile('a1b2c3d4-0000-4000-8000-0123456789ab')).rejects.toThrow(/Rock fetch network error/);
    });
  });

  describe('fetchRockContent and fetchRockContentStream', () => {
    it('fetches {ROCK_ROOT}/Content/<encoded path> with encoded segments', async () => {
      const mockStream = new ReadableStream();
      mockFetch.mockResolvedValueOnce(
        new Response(mockStream, {
          status: 200,
          headers: { 'Content-Type': 'application/pdf', 'Content-Length': '1024' },
        }),
      );

      const rawPath = 'PreacherNotes/MNL/42/deadbeef/My Sermon Notes #1.pdf';
      const response = await fetchRockContent(rawPath);

      expect(response.ok).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      const [url, init] = mockFetch.mock.calls[0];
      const root = getRockRootUrl();
      expect(url).toBe(
        `${root}/Content/PreacherNotes/MNL/42/deadbeef/My%20Sermon%20Notes%20%231.pdf`,
      );
      expect(init?.method).toBe('GET');
      expect((init?.headers as Record<string, string>)['Authorization-Token']).toBe(ROCK_API_KEY);
      expect(init?.signal).toBeDefined();
    });

    it('returns body ReadableStream from fetchRockContentStream', async () => {
      const mockStream = new ReadableStream();
      mockFetch.mockResolvedValueOnce(
        new Response(mockStream, {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        }),
      );

      const stream = await fetchRockContentStream('PreacherNotes/MNL/42/deadbeef/notes.pdf');
      expect(stream).toBeDefined();
    });

    it('throws sanitized error on non-2xx response during fetch', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('Sensitive 404 details with database password', {
          status: 404,
          statusText: 'Not Found',
        }),
      );

      let caughtError: any;
      try {
        await fetchRockContent('PreacherNotes/MNL/42/deadbeef/missing.pdf');
      } catch (err: any) {
        caughtError = err;
      }

      expect(caughtError).toBeDefined();
      expect(caughtError.message).toMatch(/Rock fetch failed with status 404: Not Found/);
      expect(caughtError.message).not.toContain('Sensitive 404 details');
      expect(caughtError.message).not.toContain('database password');
    });

    it('throws sanitized error on network error or timeout during fetch', async () => {
      mockFetch.mockRejectedValueOnce(
        new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      );

      await expect(
        fetchRockContent('PreacherNotes/MNL/42/deadbeef/missing.pdf'),
      ).rejects.toThrow(/Rock fetch network error: The operation was aborted due to timeout/);
    });
  });
});
