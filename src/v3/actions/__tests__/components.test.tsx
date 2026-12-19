/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ServiceActionsHost, type ServiceActionParts, type ServiceActionsHostProps } from '../ServiceActions';
import { CompareView } from '../CompareView';
import { CopyRowsSheet } from '../CopyRowsSheet';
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
/** The compare summary line: "<b>3 of 13</b> activities differ from 9AM." */
const findDiffer = (text = '3 of 13 activities differ from 9AM') =>
  waitFor(() => expect(document.querySelector('.v3-cmp-strip')).toHaveTextContent(text));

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

describe('CompareView (issue 300, issue 323)', () => {
  const setup = (over: Partial<ServiceActionsApi> = {}, plan = sourcePlan()) => {
    const onClose = jest.fn();
    const onOpen = jest.fn();
    const utils = render(<CompareView plan={plan} api={api(over)} now={FIXTURE_NOW} offline={false} onClose={onClose} onOpen={onOpen} />);
    return { ...utils, onClose, onOpen };
  };
  const pick = async (name: string) => fireEvent.click(await screen.findByRole('menuitem', { name }));
  const toggle = async (name: string) => fireEvent.click(await screen.findByRole('button', { name: 'Compare with ' + name }));
  const ELEVEN = 'MNL Sunday Service · 11:00 AM · today';
  const quick = (name: string) => within(screen.getByRole('group', { name: 'Services on the same day' })).getByRole('button', { name });

  it('opens full screen on this service with same-day quick toggles, then lines up the toggled service and marks what differs', async () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: 'Compare services' });
    expect(dialog).toHaveTextContent('1 of 4 services · Read only');
    expect(screen.getByText('Nothing to compare yet')).toBeInTheDocument();
    const group = await screen.findByRole('group', { name: 'Services on the same day' });
    await waitFor(() => expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['11AM', '4PM']));
    expect(group).toHaveTextContent(/^9AM with/);
    await toggle(ELEVEN);
    await findDiffer();
    expect(quick('Remove ' + ELEVEN + ' from compare')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Differs').length).toBeGreaterThanOrEqual(3);
    expect(document.querySelectorAll('ins.v3-cmp-n').length).toBeGreaterThan(0);
    expect(document.querySelector('.v3-cmp-diff')).toBeNull();
    expect(screen.getAllByRole('link', { name: /^Open \S+ to edit$/ }).map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Open 9AM to edit', '/services/2291'],
      ['Open 11AM to edit', '/services/2292'],
    ]);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('highlights only the changed words with hidden Added text, strikes nothing, and highlights a changed duration whole (Rico compare R4)', async () => {
    setup();
    await toggle(ELEVEN);
    await findDiffer();
    const added = [...document.querySelectorAll('ins.v3-cmp-n')].map((el) => el.textContent);
    expect(added).toContain('Differs: 42\u202Fmin');
    expect(added.some((text) => text?.startsWith('Added: '))).toBe(true);
    expect(document.querySelectorAll('del, s.v3-cmp-x')).toHaveLength(0);
    expect(document.querySelector('.v3-cmp-strip')).toHaveTextContent('Highlighted = different in 11AM');
  });

  it('is a real modal: the page behind is inert while open, and focus goes back on close', () => {
    const behind = document.createElement('div');
    behind.innerHTML = '<button type="button">Edit activity</button>';
    document.body.appendChild(behind);
    const opener = behind.querySelector('button')!;
    opener.focus();
    const { unmount } = setup();
    expect(behind.inert).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Compare services' }).contains(document.activeElement)).toBe(true);
    unmount();
    expect(behind.inert).toBe(false);
    expect(document.activeElement).toBe(opener);
    behind.remove();
  });

  it('opens a column service in the app, and closes compare when that service is this one', async () => {
    const { onOpen, onClose } = setup();
    await toggle(ELEVEN);
    await findDiffer();
    const [self, other] = screen.getAllByRole('link', { name: /^Open \S+ to edit$/ });
    fireEvent.click(other);
    expect(onOpen).toHaveBeenCalledWith(2292, undefined);
    // An activity's start time opens that activity in its service.
    const sermonTime = screen.getAllByRole('link', { name: /, open Sermon in 11AM$/ })[0];
    expect(sermonTime.getAttribute('href')).toMatch(/^\/services\/2292\?activity=\d+$/);
    fireEvent.click(sermonTime);
    expect(onOpen).toHaveBeenLastCalledWith(2292, Number(sermonTime.getAttribute('href')!.split('=')[1]));
    fireEvent.click(self);
    expect(onClose).toHaveBeenCalled();
  });

  it('always compares the whole run: every activity in order, no Differences only and no layout switch (Rico compare R4)', async () => {
    setup();
    await toggle(ELEVEN);
    await findDiffer();
    expect(screen.queryByRole('switch', { name: 'Differences only' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Timeline' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Table' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('tr.v3-cmp-band')).toHaveLength(13);
  });

  it('is one table: a label column, one column per service, start times in the title band and shared values in one cell', async () => {
    setup();
    await toggle(ELEVEN);
    await findDiffer();
    const table = screen.getByRole('table');
    const heads = within(table.querySelector('thead')!).getAllByRole('columnheader');
    expect(heads[0]).toHaveTextContent('Field');
    expect(heads).toHaveLength(3);
    // No Start row: each service's start time sits in the band under the title, the length under the labels.
    expect(within(table).queryByRole('rowheader', { name: 'Start' })).not.toBeInTheDocument();
    const when = table.querySelector('tr.v3-cmp-when')!;
    expect(when.querySelectorAll('td.v3-cmp-at')).toHaveLength(2);
    expect(when.querySelector('td.v3-cmp-len')?.textContent).toMatch(/^Length \d+\u202Fmin$|^Length –$/);
    expect(table.querySelectorAll('td.v3-cmp-one').length).toBeGreaterThan(0);
    expect(table.querySelectorAll('td.v3-cmp-d').length).toBeGreaterThan(0);
  });

  it('keeps the others compared when one service cannot be read, and reads it again on Try again', async () => {
    const loadPlan = jest.fn().mockResolvedValueOnce({ success: false, error: 'No access' }).mockResolvedValue({ success: true, plan: laterPlan(2292, SERVICES[1].name) });
    setup({ loadPlan });
    await toggle(ELEVEN);
    expect(await screen.findByText('Could not read this service.')).toBeInTheDocument();
    expect(quick('Remove ' + ELEVEN + ' from compare')).toHaveAttribute('data-state', 'failed');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await findDiffer();
  });

  it('adds other days through Add, stops at 4, and removes any but the last one', async () => {
    setup();
    await toggle(ELEVEN);
    await findDiffer();
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    expect(await screen.findByRole('menuitem', { name: ELEVEN + ' In compare' })).toHaveAttribute('aria-disabled', 'true');
    await pick('MNL Sunday Service · 4:00 PM · today');
    fireEvent.click(await screen.findByRole('button', { name: 'Add service' }));
    await pick('MNL Sunday Service · 9:00 AM · Sun 6 Dec');
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('4 of 4 services · Read only'));
    expect(screen.getByRole('button', { name: 'Add service' })).toBeDisabled();
    expect(quick('Remove MNL Sunday Service · 9:00 AM · Sun 6 Dec from compare')).toHaveTextContent('9AM Sun 6 Dec');
    for (const name of [ELEVEN, 'MNL Sunday Service · 4:00 PM · today', 'MNL Sunday Service · 9:00 AM · Sun 6 Dec']) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove ' + name + ' from compare' })[0]);
    }
    expect(screen.getByRole('dialog')).toHaveTextContent('1 of 4 services · Read only');
    expect(screen.getByText('Nothing to compare yet')).toBeInTheDocument();
  });

  it('disables unpressed toggles at 4 services', async () => {
    const services = [...SERVICES, { channelId: 2294, name: 'MNL Sunday Service // December 13, 2026 // 6PM', time: '6PM' }, { channelId: 2295, name: 'MNL Sunday Service // December 13, 2026 // 8PM', time: '8PM' }];
    setup({ listServices: async () => ({ success: true, services }) });
    await toggle(ELEVEN);
    await toggle('MNL Sunday Service · 4:00 PM · today');
    await toggle('MNL Sunday Service · 6:00 PM · today');
    const last = await screen.findByRole('button', { name: 'Compare with MNL Sunday Service · 8:00 PM · today' });
    expect(last).toHaveAttribute('aria-disabled', 'true');
    expect(last).toHaveAttribute('title', 'Compare holds 4 services');
  });

  it('says when there is no other service, and when listing fails', async () => {
    const { unmount } = setup({ listServices: async () => ({ success: true, services: [SERVICES[0]] }) });
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    expect(await screen.findByText('There is no other service to compare with.')).toBeInTheDocument();
    unmount();
    setup({ listServices: async () => ({ success: false, error: 'x' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not list services.');
  });

  it('goes back on Back and on Escape', async () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Back to MNL Sunday Service · 9:00 AM · today' }));
    expect(onClose).toHaveBeenCalledTimes(2);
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

  it('links the YouTube reference video, web links only (#309)', async () => {
    const song = { ...STEADFAST, youtubeUrl: 'https://www.youtube.com/watch?v=Ij-OyBWfwpQ' };
    const { unmount } = render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song }) })} onClose={() => undefined} />);
    const video = await screen.findByRole('link', { name: 'Watch on YouTube' });
    expect(video).toHaveAttribute('href', 'https://www.youtube.com/watch?v=Ij-OyBWfwpQ');
    expect(video).toHaveAttribute('target', '_blank');
    expect(video).toHaveAttribute('rel', 'noopener noreferrer');
    unmount();
    const bad = { ...STEADFAST, youtubeUrl: 'javascript:alert(1)' };
    render(<SongSheet songId={4} title="Steadfast" api={api({ loadSong: async () => ({ success: true, song: bad }) })} onClose={() => undefined} />);
    await screen.findByText('Favor Worship');
    expect(screen.queryByRole('link', { name: 'Watch on YouTube' })).not.toBeInTheDocument();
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

  it('keeps the service action menu scoped to the open service, without the Classic Grow creator', () => {
    renderHost({ extraItems: [{ id: 'history', label: 'Version history' }] });
    openMenu();
    expect(itemNames()).toEqual([
      'Share',
      'Export PDF',
      'Version history',
      'Duplicate',
      'Compare with another service',
      'Copy rows to another service',
      'Delete service',
    ]);
    expect(screen.queryByRole('menuitem', { name: /grow/i })).not.toBeInTheDocument();
  });

  it('does not render actions a viewer cannot use', () => {
    renderHost({ plan: sourcePlan(false) });
    openMenu();
    expect(itemNames()).toEqual(['Share', 'Export PDF', 'Compare with another service']);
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
      'Copy rows to another service Needs a connection',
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

  it('opens the new service after duplicating', async () => {
    const navigate = jest.fn();
    renderHost({ navigate });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/services/2300'));
  });

  it('opens Compare for a viewer too, read only', async () => {
    renderHost({ plan: sourcePlan(false) });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Compare with another service' }));
    expect(await screen.findByRole('dialog', { name: 'Compare services' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Compare with MNL Sunday Service · 11:00 AM · today' }));
    await findDiffer();
    expect(screen.getByText('Read only. To change something, open that service.')).toBeInTheDocument();
  });
});
