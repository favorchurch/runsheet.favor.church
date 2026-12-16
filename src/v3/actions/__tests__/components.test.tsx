/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ServiceActionsHost, type ServiceActionParts, type ServiceActionsHostProps } from '../ServiceActions';
import { CompareSheet } from '../CompareSheet';
import { CopyChangesSheet } from '../CopyChangesSheet';
import { DeleteServiceSheet } from '../DeleteServiceSheet';
import { DuplicateSheet } from '../DuplicateSheet';
import { ExportSheet } from '../ExportSheet';
import { ShareSheet } from '../ShareSheet';
import { SongSheet, safeHref } from '../SongSheet';
import { FIXTURE_NOW, STEADFAST, fixtureServiceApi, laterPlan, SERVICES, sourcePlan } from '../fixtures/data';
import type { ServiceActionsApi } from '../types';
import { Menu } from '@/v3/ui';
import { TextEncoder } from 'util';

// Async waits get headroom for a loaded machine; the default 1s flaked under heavy parallel load.
configure({ asyncUtilTimeout: 5000 });

// jsdom has no TextEncoder; browsers do, and the QR encoder needs it.
Object.assign(global, { TextEncoder });

afterEach(() => {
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

describe('CompareSheet (D11)', () => {
  it('lists services, shows the inline differences and the legend, and offers Copy changes', async () => {
    const onCopy = jest.fn();
    render(<CompareSheet plan={sourcePlan()} api={api()} now={FIXTURE_NOW} thisTime="9:00 AM" onClose={() => undefined} onCopyChanges={onCopy} />);
    expect(await screen.findByText('3 differences.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Compare with 11:00 AM' })).toBeInTheDocument();
    expect(screen.getByText('10 activities are the same.')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Differences' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    const sermon = within(list).getAllByRole('listitem').find((li) => li.textContent?.startsWith('Sermon'))!;
    expect(sermon.querySelector('del')).toHaveTextContent('Removed: 42 min');
    expect(sermon.querySelector('ins')).toHaveTextContent('Added: 45 min');
    expect(screen.getByText('Red is 11:00 AM. Green is this 9:00 AM plan.')).toBeInTheDocument();
    const select = screen.getByLabelText('Compare this 9:00 AM plan with');
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([
      'Sunday Service · 11:00 AM · today',
      'Sunday Service · 4:00 PM · today',
      'Sunday Service · 9:00 AM · Sun 6 Dec',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Copy changes to other services' }));
    expect(onCopy).toHaveBeenCalled();
  });

  it('reloads the comparison when another service is picked and says when nothing differs', async () => {
    const loadPlan = jest.fn(async (id: number) => ({ success: true as const, plan: id === 2293 ? { ...sourcePlan(), channelId: 2293 } : laterPlan(id, SERVICES[1].name) }));
    render(<CompareSheet plan={sourcePlan()} api={api({ loadPlan })} now={FIXTURE_NOW} onClose={() => undefined} />);
    await screen.findByText('3 differences.');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2293' } });
    expect(await screen.findByText('0 differences.')).toBeInTheDocument();
    expect(screen.getByText('No differences. 13 activities are the same.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Differences' })).not.toBeInTheDocument();
    expect(loadPlan).toHaveBeenCalledWith(2293);
  });

  it('omits Copy when the only eligible destination is identical', async () => {
    const onCopyChanges = jest.fn();
    render(<CompareSheet
      plan={sourcePlan()}
      api={api({
        listServices: async () => ({ success: true, services: SERVICES.slice(0, 2) }),
        loadPlan: async (channelId) => ({ success: true, plan: { ...sourcePlan(), channelId } }),
      })}
      now={FIXTURE_NOW}
      onClose={() => undefined}
      onCopyChanges={onCopyChanges}
    />);
    await screen.findByText('0 differences.');
    expect(screen.queryByRole('button', { name: 'Copy changes to other services' })).not.toBeInTheDocument();
    expect(onCopyChanges).not.toHaveBeenCalled();
  });

  it('keeps the compact Copy shortcut when a different sibling could still receive changes', async () => {
    const onCopyChanges = jest.fn();
    render(<CompareSheet
      plan={sourcePlan()}
      api={api({ loadPlan: async (channelId) => ({ success: true, plan: { ...sourcePlan(), channelId } }) })}
      now={FIXTURE_NOW}
      onClose={() => undefined}
      onCopyChanges={onCopyChanges}
    />);
    await screen.findByText('0 differences.');
    const copy = screen.getByRole('button', { name: 'Copy changes to other services' });
    expect(copy).toHaveTextContent(/^Copy changes$/);
    expect(onCopyChanges).not.toHaveBeenCalled();
    fireEvent.click(copy);
    expect(onCopyChanges).toHaveBeenCalledTimes(1);
  });

  it('drops a slow answer for a service that is no longer picked', async () => {
    let releaseFirst: (value: { success: true; plan: ReturnType<typeof laterPlan> }) => void = () => undefined;
    const first = new Promise<{ success: true; plan: ReturnType<typeof laterPlan> }>((resolve) => (releaseFirst = resolve));
    const loadPlan = jest.fn((id: number) => (id === 2292 ? first : Promise.resolve({ success: true as const, plan: { ...sourcePlan(), channelId: id } })));
    render(<CompareSheet plan={sourcePlan()} api={api({ loadPlan })} now={FIXTURE_NOW} onClose={() => undefined} />);
    await screen.findByText('Comparing');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2293' } });
    expect(await screen.findByText('0 differences.')).toBeInTheDocument();
    await act(async () => releaseFirst({ success: true, plan: laterPlan(2292, SERVICES[1].name) }));
    expect(screen.getByText('0 differences.')).toBeInTheDocument();
    expect(screen.queryByText('3 differences.')).not.toBeInTheDocument();
  });

  it('shows an error with Try again when the other service cannot be read', async () => {
    const loadPlan = jest.fn().mockResolvedValueOnce({ success: false, error: 'No access' }).mockResolvedValue({ success: true, plan: laterPlan(2292, SERVICES[1].name) });
    render(<CompareSheet plan={sourcePlan()} api={api({ loadPlan })} now={FIXTURE_NOW} onClose={() => undefined} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read that service.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('3 differences.')).toBeInTheDocument();
  });

  it('says so when there is no other service, and when listing fails', async () => {
    const { unmount } = render(
      <CompareSheet plan={sourcePlan()} api={api({ listServices: async () => ({ success: true, services: [SERVICES[0]] }) })} now={FIXTURE_NOW} onClose={() => undefined} />,
    );
    expect(await screen.findByText('There is no other service to compare with.')).toBeInTheDocument();
    unmount();
    render(<CompareSheet plan={sourcePlan()} api={api({ listServices: async () => ({ success: false, error: 'x' }) })} now={FIXTURE_NOW} onClose={() => undefined} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not list services.');
  });

  it('has no Copy changes button without a handler (viewers)', async () => {
    render(<CompareSheet plan={sourcePlan(false)} api={api()} now={FIXTURE_NOW} onClose={() => undefined} />);
    await screen.findByText('3 differences.');
    expect(screen.queryByRole('button', { name: 'Copy changes to other services' })).not.toBeInTheDocument();
  });
});

describe('CopyChangesSheet (M41)', () => {
  const setup = (over: Partial<ServiceActionsApi> = {}) => {
    const onDone = jest.fn();
    const services = api(over);
    render(<CopyChangesSheet plan={sourcePlan()} api={services} now={FIXTURE_NOW} thisTime="9:00 AM" onClose={() => undefined} onDone={onDone} />);
    return { onDone, services };
  };

  it('offers the changes and targets of the design, with people unticked', async () => {
    setup();
    expect(await screen.findByRole('checkbox', { name: 'Sermon: duration 45 min' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'MC2: detail' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'MC1: people (Liza Ramos)' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Sunday Service · 11:00 AM · today' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Sunday Service · 4:00 PM · today' })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Sun 6 Dec/ })).not.toBeInTheDocument();
    expect(screen.getByText('Pick what to copy from this 9:00 AM plan. Each target keeps everything you do not tick.')).toBeInTheDocument();
    expect(screen.getByText(/Copied changes go live in those services straight away and appear in their version history./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy 2 changes' })).toBeEnabled();
  });

  it('copies the ticked changes to the ticked targets only and reports through onDone', async () => {
    const saveField = jest.fn(async (input) => ({ status: 'saved' as const, itemId: input.itemId, field: input.field, value: input.value, history: { recorded: true } }));
    const { onDone } = setup({ saveField });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'MC1: people (Liza Ramos)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'MC2: detail' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sunday Service · 4:00 PM · today' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy 2 changes' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('2 changes copied to 1 service.'));
    const sent = saveField.mock.calls.map(([input]) => [input.channelId, input.field]);
    expect(sent).toEqual([
      [2292, 'DURATION'],
      [2292, 'PLATFORM'],
    ]);
  });

  it('disables the button with a reason when nothing is ticked', async () => {
    setup();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Sermon: duration 45 min' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'MC2: detail' }));
    expect(screen.getByRole('button', { name: 'Copy changes' })).toBeDisabled();
    expect(screen.getByText('Tick a change and a service.')).toBeInTheDocument();
  });

  it('keeps the sheet open with per-service results when something was not copied', async () => {
    const saveField = jest.fn().mockResolvedValue({ status: 'conflict', itemId: 1, field: 'DURATION', theirs: '50', by: null });
    const { onDone } = setup({ saveField });
    fireEvent.click(await screen.findByRole('button', { name: 'Copy 2 changes' }));
    expect(await screen.findAllByText(/Nothing was overwritten/)).not.toHaveLength(0);
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Copy/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(2);
  });

  it('explains an empty change log and a missing store', async () => {
    const { unmount } = render(
      <CopyChangesSheet plan={sourcePlan()} api={api({ getChangeLog: async () => ({ success: true, available: true, entries: [] }) })} now={FIXTURE_NOW} onClose={() => undefined} onDone={() => undefined} />,
    );
    expect(await screen.findByText(/There are no recent changes to copy/)).toBeInTheDocument();
    unmount();
    render(
      <CopyChangesSheet plan={sourcePlan()} api={api({ getChangeLog: async () => ({ success: true, available: false, reason: 'unconfigured', entries: [] }) })} now={FIXTURE_NOW} onClose={() => undefined} onDone={() => undefined} />,
    );
    expect(await screen.findByText(/Change history is not available right now/)).toBeInTheDocument();
  });

  it("says when it replaced a service's own version", async () => {
    const own = laterPlan(2292, SERVICES[1].name);
    const diverged = { ...own, activities: own.activities.map((a) => (a.id === 11 ? { ...a, durationMinutes: 50, fields: { ...a.fields, DURATION: '50' } } : a)) };
    setup({ loadPlan: async (id) => ({ success: true, plan: id === 2292 ? diverged : laterPlan(id, SERVICES[2].name) }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Copy 2 changes' }));
    expect(await screen.findByText(/Replaced this service's own version: Sermon: duration 45 min/)).toBeInTheDocument();
  });

  it('shows an error with Try again when services cannot be listed', async () => {
    const listServices = jest.fn().mockResolvedValueOnce({ success: false, error: 'x' }).mockResolvedValue({ success: true, services: SERVICES });
    setup({ listServices });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load services.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('checkbox', { name: 'MC2: detail' })).toBeInTheDocument();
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
  it('shows the facts, the files and the lyrics', async () => {
    render(<SongSheet songId={4} title="Steadfast" api={api()} onClose={() => undefined} />);
    expect(await screen.findByRole('dialog', { name: 'Steadfast' })).toBeInTheDocument();
    expect(await screen.findByText('Favor Worship')).toBeInTheDocument();
    for (const [label, value] of [['Key', 'D'], ['BPM', '68'], ['Time', '6/8'], ['CCLI', '7177412']]) {
      expect(screen.getByText(label).parentElement).toHaveTextContent(value);
    }
    const chart = screen.getByRole('link', { name: 'Chord chart (D)' });
    expect(chart).toHaveAttribute('href', 'https://files.example.org/steadfast-d.pdf');
    expect(chart).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Vocal parts' })).toBeInTheDocument();
    expect(screen.getByText('When the night is long and I cannot see')).toBeInTheDocument();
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
    expect(screen.getByText('Key').parentElement).toHaveTextContent('D');
    await act(async () => resolve({ success: true, song: null }));
    expect(await screen.findByText(/not in the Rock song library/)).toBeInTheDocument();
  });

  it('retries after an error', async () => {
    const loadSong = jest.fn().mockResolvedValueOnce({ success: false, song: null, error: 'x' }).mockResolvedValue({ success: true, song: STEADFAST });
    render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong })} onClose={() => undefined} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this song.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Favor Worship')).toBeInTheDocument();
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

  it('gives editors the full menu in design order, with Grow sync linking to the classic editor', () => {
    const navigate = jest.fn();
    renderHost({ navigate, extraItems: [{ id: 'history', label: 'Version history' }] });
    openMenu();
    expect(itemNames()).toEqual([
      'Share',
      'Export PDF',
      'Version history',
      'Duplicate',
      'Compare with another service',
      'Copy changes to other services',
      'Grow sync in classic Runsheet',
      'Delete service',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Grow sync in classic Runsheet' }));
    expect(navigate).toHaveBeenCalledWith('/create');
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

  it('leaves Share out of the menu at 1180 and up', () => {
    const listeners: Array<() => void> = [];
    window.matchMedia = jest.fn().mockImplementation(() => ({
      matches: true,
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
      'Compare with another service Needs a connection',
      'Copy changes to other services Needs a connection',
      'Delete service Needs a connection',
    ]);
    expect(screen.getByRole('menuitem', { name: 'Share' })).not.toHaveAttribute('aria-disabled');
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete service/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the song sheet through openSong', async () => {
    const { parts } = renderHost();
    act(() => parts().openSong({ id: 4, title: 'Steadfast' }));
    expect(await screen.findByRole('dialog', { name: 'Steadfast' })).toBeInTheDocument();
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

  it('a copy that finishes after its sheet was closed does not close the sheet now open', async () => {
    let release: (value: unknown) => void = () => undefined;
    const slow = new Promise((resolve) => (release = resolve));
    const saveField = jest.fn(async (input) => {
      await slow;
      return { status: 'saved' as const, itemId: input.itemId, field: input.field, value: input.value, history: { recorded: true } };
    });
    renderHost({ initialSheet: 'copy', api: api({ saveField }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Copy 2 changes' }));
    await waitFor(() => expect(saveField).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete service' }));
    expect(screen.getByRole('dialog', { name: 'Delete this service?' })).toBeInTheDocument();
    await act(async () => release(undefined));
    await screen.findByText(/changes copied to 2 services\./);
    expect(screen.getByRole('dialog', { name: 'Delete this service?' })).toBeInTheDocument();
  });

  it('opens the new service after duplicating', async () => {
    const navigate = jest.fn();
    renderHost({ navigate });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/services/2300'));
  });

  it('moves from Compare to Copy changes and shows the result toast', async () => {
    renderHost({ initialSheet: 'compare' });
    await screen.findByText('3 differences.');
    fireEvent.click(screen.getByRole('button', { name: 'Copy changes to other services' }));
    expect(await screen.findByRole('dialog', { name: 'Copy changes to other services' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy 2 changes' }));
    expect(await screen.findByText('4 changes copied to 2 services.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
