/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useMemo } from 'react';
import type { CampusClock } from '@/lib/runsheetLiveProgress';
import { DURATION_FIELD_KEY, type SaveFieldResult } from '@/lib/v3/plan/types';
import { pendingWork, useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { FieldEntry, FieldSaveTransport, FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { ACT, FIXTURE_SONGS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace, type TodayChoice } from '@/v3/workspace/ServiceWorkspace';
import { serviceWindow } from '../lifecycle';
import { useLiveService } from '../useLiveService';

/* The edit visit against the real save engine: Finish editing and a service switch discard nothing. */

const TODAY = '2026-12-13';
const CHOICES: TodayChoice[] = [
  { id: 2291, title: 'Sunday Service', time: '9:00 AM', window: { start: 480, end: 646 } },
  { id: 2292, title: 'Sunday Service', time: '11:00 AM', window: { start: 600, end: 766 } },
];

function EditingHarness({
  save,
  clock = { dateKey: TODAY, minutes: 587 },
  frozen = true,
  onPick = () => undefined,
  edits,
  canEdit = true,
}: {
  save: FieldSaveTransport;
  clock?: CampusClock;
  frozen?: boolean;
  onPick?: (id: number) => void;
  edits?: Array<{ itemId: number; field: string; value: string }>;
  canEdit?: boolean;
}) {
  const plan = useMemo(() => fixturePlan({ canEdit }), [canEdit]);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, offline: false, initial: { edits } });
  const live = useLiveService({
    serviceId: plan.channelId,
    canEdit,
    schedule: { dateKey: TODAY, timeZone: 'Asia/Manila', campusName: 'Manila' },
    window: serviceWindow(plan.activities, plan.serviceStartMinutes),
    clock,
    frozenClock: frozen,
  });
  return (
    <ServiceWorkspace
      plan={plan}
      title="Sunday Service"
      time="9:00 AM"
      date="Sun 13 Dec"
      sub="Manila · Main Auditorium"
      offline={false}
      actions={actions}
      {...editing}
      live={live}
      entry="tab"
      services={CHOICES}
      onPickService={onPick}
    />
  );
}

/** A save the test resolves itself, so a value can be seen in flight. */
function deferredSave() {
  const calls: Array<{ request: Parameters<FieldSaveTransport>[0]; resolve: (r: SaveFieldResult) => void }> = [];
  const save: FieldSaveTransport = (request) =>
    new Promise<SaveFieldResult>((resolve) => {
      calls.push({ request, resolve });
    });
  return { save, calls };
}

beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const rowButton = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });

describe('Finish editing discards nothing', () => {
  it('leaves a save in flight running, says so, and the value still reaches Rock', async () => {
    const { save, calls } = deferredSave();
    render(<EditingHarness save={save} edits={[{ itemId: ACT.sermon, field: 'AUDIO', value: '<p>Headset 2</p>' }]} />);
    expect(calls).toHaveLength(1);
    // Editing is on from the start, during the service too.
    fireEvent.click(screen.getByRole('button', { name: 'Finish editing and return to reading' }));
    expect(screen.getByText('Editing is off. 1 change is still saving.')).toBeInTheDocument();
    await act(async () => {
      calls[0].resolve({ status: 'saved', itemId: ACT.sermon, field: 'AUDIO', value: '<p>Headset 2</p>', history: { recorded: false } });
    });
    expect(calls[0].request).toMatchObject({ itemId: ACT.sermon, field: 'AUDIO', value: '<p>Headset 2</p>' });
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });
});

describe('choosing another service', () => {
  it('sends what was typed before the workspace changes service, instead of leaving it in its typing pause', () => {
    const { save, calls } = deferredSave();
    const order: string[] = [];
    const tracked: FieldSaveTransport = (request) => {
      order.push(`save ${request.field}`);
      return save(request);
    };
    render(<EditingHarness save={tracked} onPick={(id) => order.push(`pick ${id}`)} />);
    fireEvent.click(rowButton('Sermon'));
    fireEvent.click(within(flow()).getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'One minute longer' }));
    expect(calls).toHaveLength(0); // still in its typing pause
    fireEvent.click(screen.getByRole('button', { name: /Choose another service today/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /11:00 AM/ }));
    expect(order).toEqual([`save ${DURATION_FIELD_KEY}`, 'pick 2292']);
    expect(calls[0].request).toMatchObject({ itemId: ACT.sermon, field: DURATION_FIELD_KEY, value: '46' });
  });
});

describe('a running service', () => {
  it('opens with editing on for a planner (Rico, 2026-12-20: planners edit during the service)', () => {
    const { save } = deferredSave();
    render(<EditingHarness save={save} />);
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish editing and return to reading' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('stays read-only for a viewer, who has no edit controls and no Edit', () => {
    const { save } = deferredSave();
    render(<EditingHarness save={save} canEdit={false} />);
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finish editing and return to reading' })).not.toBeInTheDocument();
  });
});

describe('pendingWork', () => {
  const entry = (key: string, state: FieldEntry['state']): [string, FieldEntry] => [
    key,
    { key, itemId: 1, field: key, value: 'x', base: null, loaded: '', state },
  ];
  const snapshot = (online: boolean, ...entries: Array<[string, FieldEntry]>): FieldSyncSnapshot => ({ entries: new Map(entries), lastSavedAt: null, online });

  it('counts only the fields its words are about', () => {
    expect(pendingWork(snapshot(true, entry('a', 'saved')))).toEqual({ kind: 'saved' });
    expect(pendingWork(snapshot(true, entry('a', 'saving'), entry('b', 'pending'), entry('c', 'saved')))).toEqual({ kind: 'saving', count: 2 });
    expect(pendingWork(snapshot(true, entry('a', 'conflict'), entry('b', 'saving'), entry('c', 'saving')))).toEqual({ kind: 'conflict', count: 1 });
    expect(pendingWork(snapshot(true, entry('a', 'failed'), entry('b', 'saving')))).toEqual({ kind: 'failed', count: 1 });
    expect(pendingWork(snapshot(false, entry('a', 'local'), entry('b', 'local'), entry('c', 'saved')))).toEqual({ kind: 'offline', count: 2 });
  });
});
