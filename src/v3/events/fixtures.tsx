'use client';

import type { EventSuggestion } from '@/lib/eventSuggestions';
import type { EventMatch } from '@/lib/runsheetEvents';
import { Dialog } from '@/v3/ui';
import { V3CreateEventForm, V3EventSuggestionsPanel, V3SuggestEventForm } from './EventForms';
import './events.css';
import type { CreateEventActions } from './useCreateEventForm';
import type { EventSuggestionActions } from './useEventSuggestions';
import type { SuggestEventActions } from './useSuggestEvent';

/**
 * The event form renders (#197): filled forms with a validation error, and pending suggestions.
 * Made-up events, and fake actions in place of the server: nothing here calls Rock.
 */

const noop = () => {};

const worshipNight: EventMatch = {
  key: 'rock:MNL:2026-12-18:night of worship',
  source: 'rock',
  campus: 'MNL',
  date: '2026-12-18',
  title: 'MNL Night of Worship',
  normalizedTitle: 'night of worship',
  venue: 'Level 2 Hall',
  score: 1,
  titleScore: 1,
  dateScore: 1,
  dateDistanceDays: 0,
  sessions: [{ time: '7PM', normalizedTime: '7PM', timeSignature: '19:00:00', hasRunsheet: false, scheduleId: 9101 }],
};

const carolsPrep: EventMatch = {
  key: 'runsheet:MNL:2026-12-18:carols rehearsal',
  source: 'runsheet',
  campus: 'MNL',
  date: '2026-12-18',
  title: 'MNL Carols Rehearsal',
  normalizedTitle: 'carols rehearsal',
  venue: null,
  score: 0.6,
  titleScore: 0.4,
  dateScore: 1,
  dateDistanceDays: 0,
  sessions: [
    {
      time: '5PM',
      normalizedTime: '5PM',
      timeSignature: '17:00:00',
      hasRunsheet: true,
      channelId: 9201,
      channelName: 'MNL Carols Rehearsal // December 18, 2026 // 5PM',
    },
  ],
};

const youthCamp: EventMatch = {
  key: 'rock:MNL:2026-12-27:youth camp send-off',
  source: 'rock',
  campus: 'MNL',
  date: '2026-12-27',
  title: 'Youth Camp Send-off',
  normalizedTitle: 'youth camp send-off',
  venue: 'Main Auditorium',
  score: 1,
  titleScore: 1,
  dateScore: 1,
  dateDistanceDays: 0,
  sessions: [{ time: '6AM', normalizedTime: '6AM', timeSignature: '06:00:00', hasRunsheet: false, scheduleId: 9301 }],
};

const createActions: CreateEventActions = {
  searchEvents: async () => ({ success: true, matches: [worshipNight, carolsPrep] }),
  createEventRunsheets: async () => ({ success: false, sessions: [], error: 'Fixture: nothing is created.' }),
};

const suggestActions: SuggestEventActions = {
  searchEvents: async () => ({ success: true, matches: [youthCamp] }),
  suggestEvent: async () => ({ success: false, error: 'Fixture: nothing is sent.' }),
};

const pending = (id: string, title: string, date: string, sessions: string[], venue: string | null): EventSuggestion => ({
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
      pending('a1', 'Night of Worship', '2026-12-18', ['7PM'], 'Level 2 Hall'),
      pending('a2', 'Christmas Outreach Prep', '2026-12-20', ['2PM', '4:30PM'], null),
      pending('a3', 'Youth Camp Send-off', '2026-12-27', ['6AM'], 'Main Auditorium'),
    ],
  }),
  resolveEventSuggestion: async () => ({ success: false, error: 'Fixture: nothing is changed.' }),
};

/** cards-event-create: the Special event dialog, filled in, one session time invalid, matches listed. */
export function EventCreateFixture() {
  return (
    <Dialog open onClose={noop} title="Special event" size="wide">
      <V3CreateEventForm
        runsheetCampuses={['MNL', 'BNE']}
        homeCampus="MNL"
        onOpenExisting={noop}
        onCancel={noop}
        actions={createActions}
        initial={{
          title: 'Night of Worship',
          date: '2026-12-18',
          venue: 'Level 2 Hall',
          sessionTimes: ['7PM', '9:75PM'],
        }}
      />
    </Dialog>
  );
}

/** cards-event-suggest: the Suggest an event dialog, filled in, with an invalid time and a Rock match. */
export function EventSuggestFixture() {
  return (
    <Dialog open onClose={noop} title="Suggest an event" size="wide">
      <V3SuggestEventForm
        campuses={['MNL']}
        homeCampus="MNL"
        onOpenSession={noop}
        actions={suggestActions}
        initial={{ title: 'Youth Camp Send-off', date: '2026-12-27', timesText: '6AM, later', venue: 'Main Auditorium' }}
      />
    </Dialog>
  );
}

/** cards-event-review: pending suggestions an editor can accept or dismiss. */
export function EventReviewFixture() {
  return (
    <main className="v3-ev-fixture">
      <div className="v3-events-panel">
        <V3EventSuggestionsPanel campuses={['MNL']} actions={reviewActions} />
      </div>
    </main>
  );
}
