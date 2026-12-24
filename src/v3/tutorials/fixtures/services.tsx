'use client';

import { LightBulbIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import type { EventPermissions } from '@/lib/eventPermissions';
import type { EventMatch } from '@/lib/runsheetEvents';
import { V3SuggestEventForm } from '@/v3/events/EventForms';
import '@/v3/events/events.css';
import type { EventEntryUi } from '@/v3/events/types';
import type { SuggestEventActions } from '@/v3/events/useSuggestEvent';
import '@/v3/recovery/recovery.css';
import { UpdateToast } from '@/v3/recovery/UpdatePrompt';
import { VOLUNTEER } from '@/v3/roster/fixtures';
import { FIXTURE_GROUPS, FIXTURE_NOW, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '@/v3/services/fixtures/data';
import '@/v3/services/services.css';
import { ServicesScreen } from '@/v3/services/ServicesScreen';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { Button, Dialog } from '@/v3/ui';

/** What a volunteer on the Audio team sees: their own role on the 9AM, no key role warnings, and no Grow runsheets. */
const GROUPS = FIXTURE_GROUPS.map((group) => ({
  ...group,
  services: group.services
    .filter((service) => !service.flags.teamOnly)
    .map((service) => {
      const serves = service.id === 101;
      return { ...service, canEdit: false, youServeRole: serves ? 'FOH Engineer' : undefined, keyRolesLabel: undefined, flags: { ...service.flags, youServe: serves, keyRolesUnfilled: false } };
    }),
})).filter((group) => group.services.length > 0);

const PERMISSIONS = { suggestCampuses: ['MNL'], homeCampus: 'MNL', canCreateEvent: false } as unknown as EventPermissions;

const outreach: EventMatch = {
  key: 'rock:MNL:2026-12-19:christmas outreach prep',
  source: 'rock',
  campus: 'MNL',
  date: '2026-12-19',
  title: 'Christmas Outreach Prep',
  normalizedTitle: 'christmas outreach prep',
  venue: 'Level 2 Hall',
  score: 1,
  titleScore: 1,
  dateScore: 1,
  dateDistanceDays: 0,
  sessions: [{ time: '2PM', normalizedTime: '2PM', timeSignature: '14:00:00', hasRunsheet: false, scheduleId: 9401 }],
};

/** Fake answers in place of the server: nothing here calls Rock. */
const suggestActions: SuggestEventActions = {
  searchEvents: async () => ({ success: true, matches: [outreach] }),
  suggestEvent: async () => ({ success: false, error: 'Fixture: nothing is sent.' }),
};

function SuggestEventEntry() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon={<LightBulbIcon aria-hidden="true" className="v3-ic" />} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Suggest an event
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Suggest an event" size="wide">
        <V3SuggestEventForm actions={suggestActions} campuses={['MNL']} homeCampus="MNL" onOpenSession={() => undefined} />
      </Dialog>
    </>
  );
}

const none = () => null;
const UI: EventEntryUi = { SuggestEventEntry, SpecialEventEntry: none, PendingSuggestionsPanel: none, PendingSuggestionsLink: none };

/** `updated` shows the reload prompt an open tab gets after a release. */
export function TutorialServices({ updated = false }: { updated?: boolean }) {
  return (
    <AppShell user={VOLUNTEER} connectAi current="services">
      <ServicesScreen
        data={{ ...fixtureData(false), groups: GROUPS, campuses: ['MNL'], canPlan: false, planning: [], templates: [], serviceSources: [] }}
        serviceActions={fixtureServiceActions(false)}
        templateActions={fixtureTemplateActions}
        events={{ permissions: PERMISSIONS, ui: UI }}
        now={FIXTURE_NOW}
      />
      {updated ? <UpdateToast onReload={() => undefined} /> : null}
    </AppShell>
  );
}

export const TutorialUpdated = () => <TutorialServices updated />;
