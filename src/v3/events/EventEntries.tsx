'use client';

import { leavingWithOverlay } from '@/v3/ui/overlayHistory';
import { CalendarDaysIcon, LightBulbIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { eventPermissions } from '@/lib/eventPermissions';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import {
  countPendingEventSuggestions,
  listEventSuggestions,
  resolveEventSuggestion,
  suggestEvent,
} from '@/server-actions/eventSuggestions';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { Button, Dialog } from '@/v3/ui';
import { V3CreateEventForm, V3EventSuggestionsPanel, V3SuggestEventForm } from './EventForms';
import type { EventEntryUi, EventPermissions } from './types';

/**
 * The #149 non-Sunday event flows inside V3: the V3 create, suggest and review forms in V3 dialogs.
 * They share their hooks, rules and server actions with the classic forms on /create.
 */
export { eventPermissions };

const CREATE_ACTIONS = { searchEvents: rockSearchEvents, createEventRunsheets: rockCreateEventRunsheets };
const SUGGEST_ACTIONS = { searchEvents: rockSearchEvents, suggestEvent };
const REVIEW_ACTIONS = { listEventSuggestions, resolveEventSuggestion };
/** Outcomes followed by navigation go to the app-wide toaster, which survives the route change. */
const announce = (message: string) => {
  toast.success(message);
};

const servicePath = (channelId: number) => `/services/${channelId}`;

/** Suggest an event (viewers, view-only and Grow editors): opens the suggest form. */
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
        <V3SuggestEventForm
          actions={SUGGEST_ACTIONS}
          campuses={permissions.suggestCampuses}
          homeCampus={permissions.homeCampus}
          onOpenSession={(channelId) => {
            leavingWithOverlay();
            setOpen(false);
            router.push(servicePath(channelId));
          }}
        />
      </Dialog>
    </>
  );
}

/** Special event (full editors): opens the event create form. */
export function SpecialEventEntry({ permissions }: { permissions: EventPermissions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!permissions.canCreateEvent) return null;
  const openService = (channelId: number) => {
    leavingWithOverlay();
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
        <V3CreateEventForm
          actions={CREATE_ACTIONS}
          announce={announce}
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
      <V3EventSuggestionsPanel actions={REVIEW_ACTIONS} announce={announce} campuses={campuses} onLoaded={() => {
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
