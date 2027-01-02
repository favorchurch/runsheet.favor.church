/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ServiceActionsHost, type ServiceActionParts, type ServiceActionsHostProps } from '../ServiceActions';
import { CopyRowsSheet } from '../CopyRowsSheet';
import { DeleteServiceSheet } from '../DeleteServiceSheet';
import { DuplicateSheet } from '../DuplicateSheet';
import { ExportSheet } from '../ExportSheet';
import { ShareSheet } from '../ShareSheet';
import { SongSheet } from '../SongSheet';
import { safeHref } from '@/lib/safeHref';
import { parseRockSongContent } from '@/lib/songParser';
import { sectionPlan } from '@/v3/sections/fixtures/rows';
import { copySongApi, copySongSourcePlan, FIXTURE_NOW, STEADFAST, fixtureServiceApi, SERVICES, sourcePlan } from '../fixtures/data';
import type { ServiceActionsApi } from '../types';
import { Menu } from '@/v3/ui';
import { TextEncoder } from 'util';

// Async waits get headroom for a loaded machine; the default 1s flaked under heavy parallel load.
configure({ asyncUtilTimeout: 5000 });

// jsdom has no TextEncoder; browsers do, and the QR encoder needs it.
Object.assign(global, { TextEncoder });

const onlineDescriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
afterEach(() => {
  if (onlineDescriptor) Object.defineProperty(navigator, 'onLine', onlineDescriptor);
  else Reflect.deleteProperty(navigator, 'onLine');
  jest.restoreAllMocks();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

const api = (over: Partial<ServiceActionsApi> = {}): ServiceActionsApi => ({ ...fixtureServiceApi(), ...over });

describe('ShareSheet (M38)', () => {
  it('shows the link, a QR code, the sign-in note and copies the link', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<ShareSheet url="https://runsheet.favor.church/2291" onClose={() => undefined} />);
    expect(screen.getByRole('dialog', { name: 'Share this runsheet' })).toBeInTheDocument();
    expect(screen.getByText(/signs in first and sees only what their access allows/)).toBeInTheDocument();
    expect(screen.getByText('runsheet.favor.church/2291')).toBeInTheDocument();
    const qr = screen.getByRole('img', { name: 'QR code for this runsheet link' });
    expect(qr.querySelector('path')?.getAttribute('d')?.length).toBeGreaterThan(100);
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://runsheet.favor.church/2291'));
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument();
  });

  it('focuses its heading on open, not Copy link (MG-37)', () => {
    render(<ShareSheet url="https://runsheet.favor.church/2291" onClose={() => undefined} />);
    const heading = screen.getByRole('heading', { name: 'Share this runsheet' });
    expect(heading.contains(document.activeElement)).toBe(true);
    expect(screen.getByRole('button', { name: 'Copy link' })).not.toHaveFocus();
  });

  it('says so when the browser blocks copying', async () => {
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockRejectedValue(new Error('denied')) } });
    render(<ShareSheet url="https://runsheet.favor.church/2291" onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText(/Copying was blocked/)).toBeInTheDocument();
  });
});

describe('ExportSheet', () => {
  beforeEach(() => {
    URL.createObjectURL = jest.fn(() => 'blob:x');
    URL.revokeObjectURL = jest.fn();
  });
  let downloaded: string[] = [];
  beforeEach(() => {
    downloaded = [];
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloaded.push(this.download);
    });
  });

  it('exports the chosen team view and key roles choice and says preacher notes are never included', async () => {
    const exportPdf = jest.fn().mockResolvedValue({ success: true, filename: 'a.pdf', base64: 'JVBERg==' });
    const onDone = jest.fn();
    render(<ExportSheet channelId={2291} initialView="band" savedAt="9:46 AM" api={{ exportPdf }} onClose={() => undefined} onDone={onDone} />);
    expect(screen.getByLabelText('Team view')).toHaveValue('band');
    expect(screen.getByText(/Preacher notes are never included. The PDF shows the plan as saved at 9:46 AM./)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Team view'), { target: { value: 'lighting' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include key roles' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('PDF downloaded.'));
    expect(exportPdf).toHaveBeenCalledWith({ channelId: 2291, view: 'lighting', includeKeyRoles: false });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(downloaded).toEqual(['a.pdf']);
  });

  it('keeps the sheet open with an alert when the export fails', async () => {
    const exportPdf = jest.fn().mockResolvedValue({ success: false, error: 'Could not make the PDF right now.' });
    const onDone = jest.fn();
    render(<ExportSheet channelId={1} initialView="all" api={{ exportPdf }} onClose={() => undefined} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not make the PDF right now.');
    expect(onDone).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});

describe('CopyRowsSheet', () => {
  const setup = (over: Partial<ServiceActionsApi> = {}) => {
    const onDone = jest.fn();
    render(<CopyRowsSheet plan={sourcePlan()} api={api(over)} now={FIXTURE_NOW} thisTime="9:00 AM" onClose={() => undefined} onDone={onDone} />);
    return onDone;
  };

  async function pickAndReview(...rows: string[]) {
    for (const name of rows) fireEvent.click(await screen.findByRole('checkbox', { name }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Sunday Service · 11:00 AM · today' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview copy' }));
  }

  it('lists all rows, including unchanged rows, and requires explicit destination and people choices', async () => {
    setup();
    expect(await screen.findByRole('checkbox', { name: '#2 All-In Huddle' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: '#11 Sermon' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Include people assignments/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Sunday Service · 11:00 AM · today' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Sun 6 Dec/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview copy' })).toBeDisabled();
  });

  it('previews an unchanged row to add and a reordered row conflict before applying only what was approved', async () => {
    const applyCopyRows = jest.fn().mockResolvedValue({ added: 1, updated: 0, failures: [] });
    const onDone = setup({ applyCopyRows });
    await pickAndReview('#2 All-In Huddle', '#11 Sermon');
    expect(await screen.findByText('Add')).toBeInTheDocument();
    expect(screen.getByText('Conflict')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Replace Duration/ })).not.toBeChecked();
    expect(applyCopyRows).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Copy rows' }));
    expect(await screen.findByRole('status')).toHaveTextContent('1 added, 0 updated.');
    expect(applyCopyRows).toHaveBeenCalledWith({ sourceId: 2291, targetId: 2292, itemIds: [2, 11], includePeople: false, replaceFields: [], fingerprint: 'fixture' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalledWith('1 row copied.');
  });

  describe('songs in the preview (issue 508)', () => {
    const TITLES: Record<number, string> = { 4: 'Steadfast', 7: 'Way Maker', 12: 'Goodness of God' };
    const review = async (loadSong: ServiceActionsApi['loadSong']) => {
      render(<CopyRowsSheet plan={copySongSourcePlan()} api={{ ...copySongApi(), loadSong }} now={FIXTURE_NOW} onClose={() => undefined} onDone={() => undefined} />);
      await pickAndReview('#6 Fast Songs', '#8 Slow Songs');
      await screen.findByRole('checkbox', { name: /Replace Song/ });
    };

    it('reads by title, each asked for once', async () => {
      const loadSong = jest.fn(async ({ songId }: { songId: number }) => ({ success: true, song: { ...STEADFAST, cleanTitle: TITLES[songId], title: TITLES[songId] } }));
      await review(loadSong as unknown as ServiceActionsApi['loadSong']);
      expect(await screen.findByText(/Song: Way Maker/)).toBeInTheDocument();
      expect(await screen.findByRole('checkbox', { name: /Replace Song.*Goodness of God → Steadfast/ })).toBeInTheDocument();
      expect(screen.getByRole('dialog').textContent).not.toMatch(/Song #/);
      expect(loadSong.mock.calls.map(([{ songId }]) => songId).sort((a, b) => a - b)).toEqual([4, 7, 12]);
    });

    it('keeps the number of a song whose title cannot be loaded', async () => {
      await review((async ({ songId }: { songId: number }) => {
        if (songId === 12) throw new Error('offline');
        return { success: false, song: null };
      }) as unknown as ServiceActionsApi['loadSong']);
      expect(screen.getByText(/Song: Song #7/)).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: /Replace Song.*Song #12 → Song #4/ })).toBeInTheDocument();
    });
  });

  it('makes a populated target field opt-in and reports stale results without claiming a save', async () => {
    const applyCopyRows = jest.fn().mockResolvedValue({ added: 0, updated: 0, failures: [], error: 'This plan changed since preview.' });
    const onDone = setup({ applyCopyRows });
    await pickAndReview('#11 Sermon');
    expect(await screen.findByRole('checkbox', { name: /Replace Duration/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Copy rows' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Replace Duration/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy rows' }));
    expect(await screen.findByRole('status')).toHaveTextContent('This plan changed since preview.');
    expect(applyCopyRows).toHaveBeenCalledWith(expect.objectContaining({ replaceFields: ['11:DURATION'] }));
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows an error with Try again when services cannot be listed', async () => {
    const listServices = jest.fn().mockResolvedValueOnce({ success: false, error: 'x' }).mockResolvedValue({ success: true, services: SERVICES });
    setup({ listServices });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load services.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('checkbox', { name: '#2 All-In Huddle' })).toBeInTheDocument();
  });
});

describe('DuplicateSheet', () => {
  const NAME = 'MNL Sunday Service // December 13, 2026 // 9AM';

  it('defaults to the same time a week later and duplicates with the built name', async () => {
    const duplicateService = jest.fn().mockResolvedValue({ success: true, channelId: 2300 });
    const onDuplicated = jest.fn();
    render(<DuplicateSheet channelId={2291} sourceName={NAME} activityCount={13} api={{ duplicateService }} onClose={() => undefined} onDuplicated={onDuplicated} onOpenCreated={() => undefined} />);
    expect(screen.getByText('Copies all 13 activities. People and songs are copied. Roster roles are not.')).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-20');
    expect(screen.getByLabelText('Start time')).toHaveValue('09:00');
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '11:30' } });
    expect(screen.getByText('New service: MNL Sunday Service // December 20, 2026 // 11:30AM')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(onDuplicated).toHaveBeenCalledWith(2300));
    expect(duplicateService).toHaveBeenCalledWith({ channelId: 2291, name: 'MNL Sunday Service // December 20, 2026 // 11:30AM' });
  });

  it('validates the date and time before calling the server', () => {
    const duplicateService = jest.fn();
    render(<DuplicateSheet channelId={2291} sourceName={NAME} activityCount={1} api={{ duplicateService }} onClose={() => undefined} onDuplicated={() => undefined} onOpenCreated={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(screen.getByText('Choose a date.')).toBeInTheDocument();
    expect(screen.getByText('Choose a start time.')).toBeInTheDocument();
    expect(duplicateService).not.toHaveBeenCalled();
  });

  it('does not claim nothing was created when the server never answered', async () => {
    const duplicateService = jest.fn().mockRejectedValue(new Error('network'));
    render(<DuplicateSheet channelId={2291} sourceName={NAME} activityCount={1} api={{ duplicateService }} onClose={() => undefined} onDuplicated={() => undefined} onOpenCreated={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('it may have been created');
    expect(alert).not.toHaveTextContent('Nothing was created');
  });

  it('names a partly copied service, keeps it, and opens it only on request', async () => {
    const duplicateService = jest.fn().mockResolvedValue({ success: false, channelId: 2300, error: 'The new service was created, but its activities did not all copy.' });
    const onDuplicated = jest.fn();
    const onOpenCreated = jest.fn();
    render(<DuplicateSheet channelId={2291} sourceName={NAME} activityCount={13} api={{ duplicateService }} onClose={() => undefined} onDuplicated={onDuplicated} onOpenCreated={onOpenCreated} />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('MNL Sunday Service // December 20, 2026 // 9AM was created, but not every activity copied.');
    expect(alert).toHaveTextContent('Duplicating again would make a second copy');
    expect(alert).not.toHaveTextContent('Nothing was created');
    // No second attempt from here, and nothing opens by itself.
    expect(screen.queryByRole('button', { name: 'Duplicate' })).not.toBeInTheDocument();
    expect(onDuplicated).not.toHaveBeenCalled();
    expect(onOpenCreated).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open the new service' }));
    expect(onOpenCreated).toHaveBeenCalledWith(2300);
    expect(duplicateService).toHaveBeenCalledTimes(1);
  });

  it('shows the server error and keeps the entries', async () => {
    const duplicateService = jest.fn().mockResolvedValue({ success: false, error: 'A service with this name already exists.' });
    const onDuplicated = jest.fn();
    render(<DuplicateSheet channelId={2291} sourceName={NAME} activityCount={1} api={{ duplicateService }} onClose={() => undefined} onDuplicated={onDuplicated} onOpenCreated={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A service with this name already exists. Nothing was created.');
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-20');
    expect(onDuplicated).not.toHaveBeenCalled();
  });
});

describe('DeleteServiceSheet', () => {
  it('names the service and what goes, and deletes only on confirm', async () => {
    const deleteService = jest.fn().mockResolvedValue({ success: true });
    const onDeleted = jest.fn();
    render(<DeleteServiceSheet channelId={2291} label="Sunday Service · 9:00 AM · today" activityCount={13} api={{ deleteService }} onClose={() => undefined} onDeleted={onDeleted} />);
    expect(screen.getByRole('dialog', { name: 'Delete this service?' })).toHaveTextContent('Sunday Service · 9:00 AM · today. The runsheet and its 13 activities are removed for everyone.');
    expect(deleteService).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete service' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(deleteService).toHaveBeenCalledWith(2291);
  });

  it('cancel deletes nothing, and a failure stays open with an alert', async () => {
    const deleteService = jest.fn().mockResolvedValue({ success: false, error: 'Unauthorized' });
    const onClose = jest.fn();
    const onDeleted = jest.fn();
    render(<DeleteServiceSheet channelId={1} label="x" activityCount={1} api={{ deleteService }} onClose={onClose} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(deleteService).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete service' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unauthorized');
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe('SongSheet (M37)', () => {
  const NOTE = '(based on the recording by Harbor Street)';
  it.each([
    ['the note alone', `**Key:** A\n${NOTE}\n---\n## Chorus\nSing`, ['Sing']],
    ['lyrics, then a heading', `**Key:** A\n${NOTE}\n---\nVerse one\n## Chorus\nSing`, ['Verse one', 'Sing']],
    ['no heading at all', `**Key:** A\n${NOTE}\n\n---\n\nVerse one`, ['Verse one']],
    ['a line before the facts', `Intro\n**Key:** A\n${NOTE}\n---\nVerse one`, ['Intro\nVerse one']],
  ])('shows the version note once and keeps every lyric: %s', async (_what, Content, lyrics) => {
    const song = parseRockSongContent({ Id: 4, Title: 'Steadfast', Content });
    render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song }) })} onClose={() => undefined} />);
    expect(await screen.findAllByText(/based on the recording by Harbor Street/)).toHaveLength(1);
    expect([...document.querySelectorAll('.v3-act-lyrics')].map((p) => p.textContent)).toEqual(lyrics);
  });

  it.each([
    ['**Version:** Live\n---\nLive in me', 'Live', 'Live in me'],
    ['**Arrangement:** A\n---\n## Verse 1\nAmazing grace', 'A', 'Amazing grace'],
    ['**Version:** Live\n---\nLive', 'Live', 'Live'],
  ])('a version fact never cuts the lyrics: %j', async (Content, version, lyrics) => {
    const song = parseRockSongContent({ Id: 4, Title: 'Steadfast', Content });
    render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song }) })} onClose={() => undefined} />);
    expect((await screen.findAllByText(version))[0]).toHaveClass('v3-muted');
    expect([...document.querySelectorAll('.v3-act-lyrics')].map((p) => p.textContent)).toEqual([lyrics]);
  });

  it('shows the facts, the files and the lyrics', async () => {
    render(<SongSheet songId={4} title="Steadfast" api={api()} onClose={() => undefined} />);
    expect(await screen.findByRole('dialog', { name: 'Steadfast' })).toBeInTheDocument();
    expect(await screen.findByText('Favor Worship')).toBeInTheDocument();
    for (const [label, value] of [['Original key', 'D'], ['BPM', '68'], ['Time', '6/8'], ['CCLI', '7177412']]) {
      expect(screen.getByText(label).parentElement).toHaveTextContent(value);
    }
    const chart = screen.getByRole('link', { name: 'Chord chart (D)' });
    expect(chart).toHaveAttribute('href', 'https://files.example.org/steadfast-d.pdf');
    expect(chart).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Vocal parts' })).toBeInTheDocument();
    expect(screen.getByText('When the night is long and I cannot see')).toBeInTheDocument();
  });

  it('links the YouTube reference video, web links only (#309)', async () => {
    const song = { ...STEADFAST, youtubeUrl: 'https://www.youtube.com/watch?v=Ij-OyBWfwpQ' };
    const { unmount } = render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song }) })} onClose={() => undefined} />);
    const video = await screen.findByRole('link', { name: 'Watch on YouTube' });
    expect(await screen.findByTitle('Steadfast on YouTube')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/Ij-OyBWfwpQ');
    expect(video).toHaveAttribute('href', 'https://www.youtube.com/watch?v=Ij-OyBWfwpQ');
    expect(video).toHaveAttribute('target', '_blank');
    expect(video).toHaveAttribute('rel', 'noopener noreferrer');
    unmount();
    const bad = { ...STEADFAST, youtubeUrl: 'javascript:alert(1)' };
    render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song: bad }) })} onClose={() => undefined} />);
    await screen.findByText('Favor Worship');
    expect(screen.queryByRole('link', { name: 'Watch on YouTube' })).not.toBeInTheDocument();
  });

  it('keeps song text offline and mounts the video after reconnecting', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const song = { ...STEADFAST, youtubeUrl: 'https://www.youtube.com/watch?v=Ij-OyBWfwpQ' };
    const { unmount } = render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song }) })} onClose={() => undefined} />);
    await screen.findByText('When the night is long and I cannot see');
    expect(screen.queryByTitle('Steadfast on YouTube')).toBeNull();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    fireEvent(window, new Event('online'));
    expect(await screen.findByTitle('Steadfast on YouTube')).toBeInTheDocument();
    unmount();
  });

  it('only opens web links', async () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('not a url')).toBeNull();
    expect(safeHref('https://x.example/a.pdf')).toBe('https://x.example/a.pdf');
    const song = { ...STEADFAST, sheetMusicLinks: [{ label: 'Bad', url: 'javascript:alert(1)' }] };
    render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song }) })} onClose={() => undefined} />);
    await screen.findByText('Favor Worship');
    expect(screen.queryByRole('link', { name: 'Bad' })).not.toBeInTheDocument();
  });

  it('shows the key and BPM the activity had while loading, then not-found and error states', async () => {
    let resolve: (value: { success: boolean; song: null }) => void = () => undefined;
    const pending = new Promise<{ success: boolean; song: null }>((r) => (resolve = r));
    render(<SongSheet songId={4} title="Steadfast" songKey="D" bpm={68} api={api({ loadSong: () => pending })} onClose={() => undefined} />);
    expect(screen.getByText('Loading song')).toBeInTheDocument();
    expect(screen.getByText('Original key').parentElement).toHaveTextContent('D');
    await act(async () => resolve({ success: true, song: null }));
    expect(await screen.findByText(/not in the Rock song library/)).toBeInTheDocument();
  });

  it.each([
    ['Song (E)', 'E'],
    ['Song (Bb–B→C)', 'Bb-B-C'],
    ['Song (Live)', null],
  ])('shows service keys for %s through loading, failure and loaded states', async (activityTitle, expected) => {
    let resolve: (value: any) => void = () => undefined;
    const pending = new Promise<any>((r) => { resolve = r; });
    const loadSong = jest.fn().mockReturnValueOnce(pending).mockResolvedValue({ success: true, song: STEADFAST });
    render(<SongSheet songId={4} title="Steadfast" activityTitle={activityTitle} songKey="D" api={api({ loadSong })} onClose={() => undefined} />);
    const check = () => {
      const key = screen.queryByText('Key for this service');
      if (expected) expect(key?.parentElement).toHaveTextContent(expected);
      else expect(key).not.toBeInTheDocument();
      expect(screen.getByText('Original key').parentElement).toHaveTextContent('D');
    };
    check();
    await act(async () => resolve({ success: false, song: null, error: 'x' }));
    await screen.findByRole('alert');
    check();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Favor Worship');
    check();
  });

  it('retries after an error', async () => {
    const loadSong = jest.fn().mockResolvedValueOnce({ success: false, song: null, error: 'x' }).mockResolvedValue({ success: true, song: STEADFAST });
    render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong })} onClose={() => undefined} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this song.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Favor Worship')).toBeInTheDocument();
  });

  it('shows Open in Songs in the footer and Archived in Songs when requested (issue 669)', async () => {
    const { rerender } = render(
      <SongSheet songId={4} title="Steadfast" api={api()} onClose={() => undefined} libraryHref="/songs?song=4" archived />,
    );
    expect(await screen.findByText('Archived in Songs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Songs' })).toHaveAttribute('href', '/songs?song=4');

    rerender(<SongSheet songId={4} title="Steadfast" api={api()} onClose={() => undefined} libraryHref="/songs?song=4" />);
    expect(screen.queryByText('Archived in Songs')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open in Songs' })).toHaveAttribute('href', '/songs?song=4');
  });

  it('omits Open in Songs when the song is not found in Rock', async () => {
    render(
      <SongSheet
        songId={4}
        title="Steadfast"
        api={api({ loadSong: async () => ({ success: true, song: null }) })}
        onClose={() => undefined}
        libraryHref="/songs?song=4"
      />,
    );
    expect(await screen.findByText(/not in the Rock song library/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open in Songs' })).toBeNull();
  });
});

describe('ServiceActionsHost', () => {
  const renderHost = (over: Partial<ServiceActionsHostProps> = {}) => {
    let parts: ServiceActionParts | undefined;
    const utils = render(
      <ServiceActionsHost plan={sourcePlan()} api={api()} now={FIXTURE_NOW} origin="https://runsheet.favor.church" offline={false} navigate={jest.fn()} {...over}>
        {(p) => {
          parts = p;
          return (
            <header>
              {p.headerTools}
              <Menu label="More actions" trigger="More" items={p.moreItems} />
            </header>
          );
        }}
      </ServiceActionsHost>,
    );
    return { ...utils, parts: () => parts! };
  };
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  const itemNames = () => screen.getAllByRole('menuitem').map((el) => el.textContent);

  it('moves to the duplicate without stepping back over the closing sheet, which would cancel the move (issue 342 review B1)', async () => {
    const navigate = jest.fn();
    const back = jest.spyOn(window.history, 'back');
    renderHost({ navigate, initialSheet: 'duplicate', api: api({ duplicateService: jest.fn().mockResolvedValue({ success: true, channelId: 2300 }) }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/services/2300'));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(back).not.toHaveBeenCalled();
  });

  it('keeps the service action menu scoped to the open service, without the Classic Grow creator', () => {
    renderHost({ extraItems: [{ id: 'history', label: 'Version history' }] });
    openMenu();
    expect(itemNames()).toEqual([
      'Share',
      'Export PDF',
      'Version history',
      'Duplicate',
      'Copy rows to another service',
      'Delete service',
    ]);
    expect(screen.queryByRole('menuitem', { name: /grow/i })).not.toBeInTheDocument();
  });

  it('no longer offers compare in More: the same-day toggles are its one way in (issue 330)', () => {
    renderHost();
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /compare/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Compare services' })).not.toBeInTheDocument();
  });

  it('does not render actions a viewer cannot use', () => {
    renderHost({ plan: sourcePlan(false) });
    openMenu();
    expect(itemNames()).toEqual(['Share', 'Export PDF']);
    expect(screen.queryByRole('menuitem', { name: /Grow sync/ })).not.toBeInTheDocument();
  });

  it('never opens editor sheets for a viewer even when asked to', () => {
    renderHost({ plan: sourcePlan(false), initialSheet: 'delete' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    renderHost({ plan: sourcePlan(false), initialSheet: 'copy' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders a Share button for the header and opens the sheet with the service link', () => {
    renderHost();
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(screen.getByRole('dialog', { name: 'Share this runsheet' })).toBeInTheDocument();
    expect(screen.getByText('runsheet.favor.church/2291')).toBeInTheDocument();
  });

  it('leaves Share out of the menu at 900 and up, where it is in the first header bar (issue 330)', () => {
    const listeners: Array<() => void> = [];
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query === '(min-width: 900px)',
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener: jest.fn(),
    })) as unknown as typeof window.matchMedia;
    renderHost();
    openMenu();
    expect(itemNames()[0]).toBe('Export PDF');
  });

  it('disables everything but Share offline and says why', () => {
    renderHost({ offline: true });
    openMenu();
    const items = screen.getAllByRole('menuitem');
    const disabled = items.filter((el) => el.getAttribute('aria-disabled') === 'true').map((el) => el.textContent);
    expect(disabled).toEqual([
      'Export PDF Needs a connection',
      'Duplicate Needs a connection',
      'Copy rows to another service Needs a connection',
      'Delete service Needs a connection',
    ]);
    expect(screen.getByRole('menuitem', { name: 'Share' })).not.toHaveAttribute('aria-disabled');
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete service/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the song sheet through openSong with Open in Songs and Archived in Songs', async () => {
    const { parts } = renderHost();
    act(() => parts().openSong({ id: 4, title: 'Steadfast', archived: true }));
    expect(await screen.findByRole('dialog', { name: 'Steadfast' })).toBeInTheDocument();
    expect(await screen.findByText('Archived in Songs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Songs' })).toHaveAttribute('href', '/songs?song=4');
  });

  it.each(['s4', 0, -1, '', 1.5])('omits Open in Songs when openSong receives invalid id %p', async (id) => {
    const { parts } = renderHost();
    act(() => parts().openSong({ id, title: 'Steadfast' }));
    expect(await screen.findByRole('dialog', { name: 'Steadfast' })).toBeInTheDocument();
    expect(await screen.findByText('Favor Worship')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open in Songs' })).toBeNull();
  });

  it('shows the key typed in the activity title as the key for this service', async () => {
    const { parts } = renderHost();
    act(() => parts().openSong({ id: 4, title: 'Steadfast', activityTitle: 'Song (Bb-B)' }));
    expect(await screen.findByRole('dialog', { name: 'Steadfast' })).toBeInTheDocument();
    expect(screen.getByText('Key for this service').parentElement).toHaveTextContent('Bb-B');
  });

  it('deletes the service, then leaves for the services list', async () => {
    const navigate = jest.fn();
    const deleteService = jest.fn().mockResolvedValue({ success: true });
    renderHost({ navigate, api: api({ deleteService }) });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete service' }));
    expect(screen.getByRole('dialog', { name: 'Delete this service?' })).toHaveTextContent('Sunday Service · 9:00 AM · today');
    fireEvent.click(screen.getByRole('button', { name: 'Delete service' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/services'));
    expect(deleteService).toHaveBeenCalledWith(2291);
  });

  it('prevents dismissing the copy sheet while writes are in progress', async () => {
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const applyCopyRows = jest.fn(async () => {
      await slow;
      return { added: 1, updated: 0, failures: [] };
    });
    renderHost({ initialSheet: 'copy', api: api({ applyCopyRows }) });
    fireEvent.click(await screen.findByRole('checkbox', { name: '#2 All-In Huddle' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Sunday Service · 11:00 AM · today' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview copy' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Copy rows' }));
    await waitFor(() => expect(applyCopyRows).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog', { name: 'Copy rows to another service' })).toBeInTheDocument();
    await act(async () => release());
    expect(await screen.findByText('1 added, 0 updated.', { exact: false })).toBeInTheDocument();
  });

  it('counts activities only in the Duplicate and Delete service sheets, not section headings', async () => {
    const plan = sectionPlan('sections', { canEdit: true });
    expect(plan.activities.filter((a) => a.section)).toHaveLength(5);
    expect(plan.activities).toHaveLength(20);
    renderHost({ plan, initialSheet: 'duplicate' });
    expect(await screen.findByText('Copies all 15 activities. People and songs are copied. Roster roles are not.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete service' }));
    expect(screen.getByRole('dialog', { name: 'Delete this service?' })).toHaveTextContent('The runsheet and its 15 activities are removed for everyone.');
  });

  it('opens the new service after duplicating', async () => {
    const navigate = jest.fn();
    renderHost({ navigate });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/services/2300'));
  });
});
