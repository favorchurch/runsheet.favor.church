'use client';

import { CalendarDaysIcon, LightBulbIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CreateEventForm, allowedEventCampuses } from '@/components/runsheet/CreateEventForm';
import { EventSuggestionsPanel } from '@/components/runsheet/EventSuggestionsPanel';
import { SuggestEventForm } from '@/components/runsheet/SuggestEventButton';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { countPendingEventSuggestions } from '@/server-actions/eventSuggestions';
import { Button, Dialog } from '@/v3/ui';
import type { EventAccess } from './access';
import type { EventEntryUi, EventPermissions } from './types';

/**
 * The #149 non-Sunday event flows inside V3: the classic SuggestEventForm, CreateEventForm and
 * EventSuggestionsPanel mounted in V3 dialogs. Same components, same server actions.
 */
const NONE: EventPermissions = { suggestCampuses: [], reviewCampuses: [], canCreateEvent: false, createScope: [], homeCampus: null };

/** The same rules as the classic RunsheetManager (growOnly, templateCampuses, suggestCampuses, Special event). */
export function eventPermissions(access?: EventAccess | null): EventPermissions {
  if (!access) return NONE;
  const growOnly = !access.fullEditor;
  return {
    suggestCampuses: growOnly ? allowedEventCampuses(access.viewScope) : [],
    reviewCampuses: growOnly ? [] : allowedEventCampuses(access.editScope),
    canCreateEvent: access.canEdit && !growOnly && access.editScope.length > 0,
    createScope: access.editScope,
    homeCampus: access.homeCampus,
  };
}

const servicePath = (channelId: number) => `/services/${channelId}`;

/** Suggest an event (viewers, view-only and Grow editors): opens the classic suggest form. */
export function SuggestEventEntry({ permissions }: { permissions: EventPermissions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (permissions.suggestCampuses.length === 0) return null;
  return (
    <>
      <Button
        icon={<LightBulbIcon aria-hidden="true" className="v3-ic" />}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Suggest an event
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Suggest an event" size="wide">
        <SuggestEventForm
          campuses={permissions.suggestCampuses}
          homeCampus={permissions.homeCampus}
          onOpenSession={(channelId) => {
            setOpen(false);
            router.push(servicePath(channelId));
          }}
        />
      </Dialog>
    </>
  );
}

/** Special event (full editors): opens the classic event create form. */
export function SpecialEventEntry({ permissions }: { permissions: EventPermissions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!permissions.canCreateEvent) return null;
  const openService = (channelId: number) => {
    setOpen(false);
    router.push(servicePath(channelId));
  };
  return (
    <>
      <Button
        icon={<CalendarDaysIcon aria-hidden="true" className="v3-ic" />}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Special event
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Special event" size="wide">
        <CreateEventForm
          runsheetCampuses={permissions.createScope}
          homeCampus={permissions.homeCampus}
          onCreated={(channelId) => openService(channelId)}
          onPartialCreated={() => router.refresh()}
          onOpenExisting={openService}
          onCancel={() => setOpen(false)}
        />
      </Dialog>
    </>
  );
}

/**
 * Pending suggestions for the campus in view, limited to campuses this editor may review (the
 * classic panelCampuses rule). The panel renders nothing when none are pending.
 */
export function PendingSuggestionsPanel({
  permissions,
  campus,
}: {
  permissions: EventPermissions;
  campus: RunsheetCampusCode | null;
}) {
  const router = useRouter();
  const initialCampus = useRef(campus);
  const arrival = useRef(true);
  const panelRef = useRef<HTMLDivElement>(null);
  if (campus !== initialCampus.current) arrival.current = false;
  const campuses = campus ? permissions.reviewCampuses.filter((c) => c === campus) : permissions.reviewCampuses;
  if (campuses.length === 0) return null;
  return (
    <div id="event-suggestions" className="v3-events-panel" ref={panelRef}>
      <EventSuggestionsPanel campuses={campuses} onLoaded={() => {
        if (arrival.current && window.location.hash === '#event-suggestions') panelRef.current?.scrollIntoView();
        arrival.current = false;
      }} onAccepted={(channelId) => router.push(servicePath(channelId))} />
    </div>
  );
}

/** Home, editors: a link to Services when suggestions are pending for a campus they review. */
export function PendingSuggestionsLink({ permissions }: { permissions: EventPermissions }) {
  const [pending, setPending] = useState<{ count: number; firstCampus: RunsheetCampusCode | null }>({ count: 0, firstCampus: null });
  const campusKey = permissions.reviewCampuses.join(',');

  useEffect(() => {
    if (!campusKey) return;
    let live = true;
    const campuses = campusKey.split(',') as RunsheetCampusCode[];
    // One request for every campus this person reviews, not one each.
    void countPendingEventSuggestions({ campuses })
      .catch(() => null)
      .then((result) => {
        if (live) setPending(result?.success ? result : { count: 0, firstCampus: null });
      });
    return () => {
      live = false;
    };
  }, [campusKey]);

  const { count, firstCampus } = pending;
  if (count === 0 || !firstCampus) return null;
  return (
    <Link className="v3-btn" href={`/services?campus=${encodeURIComponent(firstCampus)}#event-suggestions`}>
      <LightBulbIcon aria-hidden="true" className="v3-ic" />
      {count === 1 ? '1 suggested event to review' : `${count} suggested events to review`}
    </Link>
  );
}

/** The entries a page client hands to its screen. */
export const eventEntryUi: EventEntryUi = {
  SuggestEventEntry,
  SpecialEventEntry,
  PendingSuggestionsPanel,
  PendingSuggestionsLink,
};
