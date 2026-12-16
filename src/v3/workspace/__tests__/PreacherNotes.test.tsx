/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PREACHER_NOTES_MAX_BYTES } from '@/lib/preacherNotes';
import type { PreacherNote } from '@/types/PreacherNotes';
import { PreacherNotesSection } from '../PreacherNotes';

const fetchMock = jest.fn();

const NOTE: PreacherNote = { name: 'Rooted part 3.pdf', path: 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000aa', size: 219_136 };
const OTHER: PreacherNote = { name: 'Second.pdf', path: 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000bb' };

/** Holds the list the way the workspace does, so both copies of the section follow a change. */
function Harness({ initial = [NOTE], canEdit = true, offline = false }: { initial?: PreacherNote[]; canEdit?: boolean; offline?: boolean }) {
  const [notes, setNotes] = useState<readonly PreacherNote[]>(initial);
  return <PreacherNotesSection channelId={42} notes={notes} onNotesChange={setNotes} canEdit={canEdit} offline={offline} />;
}

const pdf = (name = 'new.pdf', size = 100) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });
const attach = (...files: File[]) => fireEvent.change(screen.getByLabelText('Attach PDF', { selector: 'input' }), { target: { files } });

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('PreacherNotesSection caption', () => {
  it('says anyone who can edit the runsheet can see and edit the section', () => {
    render(<Harness />);
    expect(screen.getByText('Anyone who can edit this runsheet can see and edit this section.')).toBeInTheDocument();
    expect(screen.queryByText(/Only the preacher/)).not.toBeInTheDocument();
    expect(screen.getByText('Restricted')).toBeInTheDocument();
  });
});

describe('an editor', () => {
  it('sees the notes, an Attach PDF button and a Remove button on each note', () => {
    render(<Harness initial={[NOTE, OTHER]} />);
    expect(screen.getByRole('link', { name: 'Rooted part 3.pdf' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attach PDF' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Remove Rooted part 3.pdf' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Second.pdf' })).toBeInTheDocument();
  });

  it('adds a PDF through the upload route for this runsheet and lists it', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, notes: [NOTE, OTHER] }) });
    render(<Harness />);
    attach(pdf('Second.pdf'));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Second.pdf' })).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/runsheet-notes/upload?channelId=42');
    expect(init.method).toBe('POST');
    expect((init.body as FormData).get('file')).toBeInstanceOf(File);
  });

  it.each([
    ['a file that is not a PDF', new File(['x'], 'photo.png', { type: 'image/png' }), 'Only PDF files are allowed.'],
    ['a PDF over the size limit', pdf('big.pdf', PREACHER_NOTES_MAX_BYTES + 1), 'File size exceeds maximum allowed size (4.4 MB).'],
  ])('refuses %s without sending it', (_label, file, message) => {
    render(<Harness />);
    attach(file);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the server's message when the upload is refused, and lets it be dismissed", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'This runsheet already has the maximum of 10 preacher notes.' }),
    });
    render(<Harness />);
    attach(pdf());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('maximum of 10 preacher notes'));
    expect(screen.getAllByRole('link')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error for new.pdf' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks before removing, then takes only that note off the list', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, notes: [OTHER] }) });
    render(<Harness initial={[NOTE, OTHER]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rooted part 3.pdf' }));
    expect(screen.getByText(/The file stays in Rock's Asset Manager/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Rooted part 3.pdf' })).not.toBeInTheDocument());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/runsheet-notes?channelId=42&path=${encodeURIComponent(NOTE.path)}`);
    expect(init.method).toBe('DELETE');
    expect(screen.getByRole('link', { name: 'Second.pdf' })).toBeInTheDocument();
  });

  it('keeps the note when Cancel is chosen', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rooted part 3.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Rooted part 3.pdf' })).toBeInTheDocument();
  });

  it('keeps the note and says so when the server refuses the removal', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'You do not have permission to edit this runsheet.' }) });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rooted part 3.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('You do not have permission to edit this runsheet.'));
    expect(screen.getByRole('link', { name: 'Rooted part 3.pdf' })).toBeInTheDocument();
  });

  it('cannot add or remove while offline, and says why', () => {
    render(<Harness offline />);
    expect(screen.getByRole('button', { name: 'Attach PDF' })).toBeDisabled();
    expect(screen.getByText('Notes cannot be changed offline.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Preacher notes' })).getByRole('link', { name: 'Rooted part 3.pdf' })).toBeInTheDocument();
  });
});

describe('while reading (no edit controls)', () => {
  it('shows and downloads the notes but offers neither add nor remove', () => {
    render(<Harness canEdit={false} />);
    expect(screen.getByRole('link', { name: 'Rooted part 3.pdf' })).toHaveAttribute(
      'href',
      '/api/runsheet-notes/file?channelId=42&path=BinaryFile%2F0b9c3f5e-0000-4000-8000-0000000000aa&download=1',
    );
    expect(screen.queryByRole('button', { name: 'Attach PDF' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  });
});
