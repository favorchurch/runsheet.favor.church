'use client';

import { CalendarDaysIcon } from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import type { EventPermissions } from '@/lib/eventPermissions';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import type { EventMatch } from '@/lib/runsheetEvents';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { fixtureBatchActions, GROW_CHOICES, GROW_DATES, growKnown, growOptions, sundayOptions } from '@/v3/batch/fixtures/data';
import { V3CreateEventForm, V3EventSuggestionsPanel } from '@/v3/events/EventForms';
import '@/v3/events/events.css';
import type { EventEntryUi } from '@/v3/events/types';
import type { CreateEventActions } from '@/v3/events/useCreateEventForm';
import type { EventSuggestionActions } from '@/v3/events/useEventSuggestions';
import { FIXTURE_NOW, PLANNER, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '@/v3/services/fixtures/data';
import '@/v3/services/services.css';
import { ServicesScreen } from '@/v3/services/ServicesScreen';
import type { ServiceActions } from '@/v3/services/types';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/templates/templates.css';
import { Button, Dialog } from '@/v3/ui';
import { Screen, SUNDAY } from '@/v3/workspace/fixtures/keyRolesStrip/screens';

/** Services as Mara, who edits runsheets at Manila. Creates answer as if Rock took them: nothing leaves the browser. */
const TYPES: ServiceType[] = ['sunday', 'youth', 'kids', 'events', 'grow'];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function serviceActions(): ServiceActions {
  const base = fixtureServiceActions(true);
  let nextId = 700;
  return {
    ...fixtureBatchActions(),
    getScheduleChoices: async (input) =>
      input.type === 'grow'
        ? { ok: true, choices: input.date === GROW_DATES[0] ? GROW_CHOICES : [], canAddSchedule: false, timeZone: 'Asia/Manila' }
        : base.getScheduleChoices(input),
    createBatch: async (input) => {
      await wait(600);
      const options = input.type === 'grow' ? growOptions() : sundayOptions(input.date, input.scheduleId);
      const rows = [...(options.sessions ?? []), ...(options.upcoming?.rows ?? []), ...(options.course ?? [])];
      const asked = [...new Map(rows.map((row) => [row.key, row])).values()].filter((row) => input.only?.includes(row.key));
      return { ok: true, rows: asked.map((row) => ({ ...row, status: 'created' as const, channelId: nextId++, startApplied: true })) };
    },
  };
}

const PERMISSIONS: EventPermissions = { suggestCampuses: [], reviewCampuses: ['MNL'], canCreateEvent: true, createScope: ['MNL'], homeCampus: 'MNL' };

const event = { campus: 'MNL', date: '2026-12-19', dateScore: 1, dateDistanceDays: 0 } as const;
const MATCHES: EventMatch[] = [
  {
    ...event,
    key: 'rock:MNL:2026-12-19:night of worship',
    source: 'rock',
    title: 'Night of Worship',
    normalizedTitle: 'night of worship',
    venue: 'Level 2 Hall',
    score: 1,
    titleScore: 1,
    sessions: [{ time: '7PM', normalizedTime: '7PM', timeSignature: '19:00:00', hasRunsheet: false, scheduleId: 9101 }],
  },
  {
    ...event,
    key: 'runsheet:MNL:2026-12-19:worship rehearsal',
    source: 'runsheet',
    title: 'Worship Rehearsal',
    normalizedTitle: 'worship rehearsal',
    venue: null,
    score: 0.6,
    titleScore: 0.4,
    sessions: [
      { time: '5PM', normalizedTime: '5PM', timeSignature: '17:00:00', hasRunsheet: true, channelId: 9201, channelName: 'MNL Worship Rehearsal // December 19, 2026 // 5PM' },
    ],
  },
];

const createActions: CreateEventActions = {
  searchEvents: async () => ({ success: true, matches: MATCHES }),
  createEventRunsheets: async ({ sessionTimes, title }) => {
    await wait(600);
    return { success: true, sessions: sessionTimes.map((time, index) => ({ time, title: `MNL ${title} // ${time}`, status: 'created' as const, id: 9300 + index })) };
  },
};

const suggestion = (id: string, title: string, date: string, sessions: string[], venue: string): EventSuggestion => ({
  id,
  campus: 'MNL',
  title,
  date,
  sessions,
  venue,
  source: 'runsheet',
  sourceRef: null,
  status: 'pending',
  suggestedByPersonId: 1,
  resolvedByPersonId: null,
  createdRunsheetIds: [],
  createdAt: '2026-12-10T02:00:00.000Z',
  updatedAt: '2026-12-10T02:00:00.000Z',
  resolvedAt: null,
});

const reviewActions: EventSuggestionActions = {
  listEventSuggestions: async () => ({
    success: true,
    suggestions: [
      suggestion('a1', 'Christmas Outreach Prep', '2026-12-19', ['2PM'], 'Level 2 Hall'),
      suggestion('a2', 'Youth Camp Send-off', '2026-12-27', ['6AM'], 'Main Auditorium'),
    ],
  }),
  resolveEventSuggestion: async () => ({ success: true }),
};

function SpecialEventEntry() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon={<CalendarDaysIcon aria-hidden="true" className="v3-ic" />} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Special event
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Special event" size="wide">
        <V3CreateEventForm actions={createActions} runsheetCampuses={['MNL']} homeCampus="MNL" onOpenExisting={() => undefined} onCancel={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

const none = () => null;
const SuggestedEvents = () => (
  <div className="v3-events-panel">
    <V3EventSuggestionsPanel campuses={['MNL']} actions={reviewActions} />
  </div>
);

/** `suggested` shows the events the team suggested, above the list. */
export function TutorialEditorServices({ suggested = false }: { suggested?: boolean }) {
  const actions = useMemo(serviceActions, []);
  const ui: EventEntryUi = { SuggestEventEntry: none, SpecialEventEntry, PendingSuggestionsPanel: suggested ? SuggestedEvents : none, PendingSuggestionsLink: none };
  const data = fixtureData(true);
  return (
    <AppShell user={PLANNER} connectAi current="services">
      <ServicesScreen
        data={{ ...data, campuses: ['MNL'], planning: data.planning.filter(({ campus }) => campus === 'MNL').map((option) => ({ ...option, types: TYPES })) }}
        serviceActions={actions}
        templateActions={fixtureTemplateActions}
        events={{ permissions: PERMISSIONS, ui }}
        now={FIXTURE_NOW}
        sheetProps={{ knownRunsheets: growKnown(), onCreated: () => undefined }}
      />
    </AppShell>
  );
}

export const TutorialSuggestedEvents = () => <TutorialEditorServices suggested />;

/** A dated runsheet, so Delete service names its date and time as the live app does. */
export const TutorialEditorRunsheet = () => <Screen {...SUNDAY} name="MNL Sunday Service // December 20, 2026 // 9AM" />;
