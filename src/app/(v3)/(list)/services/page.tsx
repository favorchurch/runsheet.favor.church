import type { Metadata } from 'next';
import '@/v3/events/events.css';
import '@/v3/services/services.css';
import '@/v3/templates/templates.css';
import '@/v3/ui/mini-loading.css';
import { arrivalChannelId, arrivalReturnPath, type ArrivalQuery } from '@/lib/v3/bridge/arrival';
import { rsvpLinkEnabled } from '@/lib/v3/bridge/flag';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { plannerCampuses } from '@/lib/v3/services/servicePermissions';
import { createGlobalRunsheet } from '@/server-actions/v3/global/createGlobalRunsheet';
import { createBatch } from '@/server-actions/v3/batch/createBatch';
import { getBatchOptions } from '@/server-actions/v3/batch/getBatchOptions';
import { createService } from '@/server-actions/v3/services/createService';
import { getScheduleChoices } from '@/server-actions/v3/services/getScheduleChoices';
import {
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  updateTemplateSettings,
} from '@/server-actions/v3/templates/templateActions';
import { eventAccess } from '@/v3/events/access';
import { AWAITING_COOKIE, isAwaitingShown } from '@/v3/services/awaiting/preference';
import { hasGlobalAccess, loadGlobalList } from '@/v3/services/global/loadGlobalList';
import { loadServicesList, loadServicesTemplates } from '@/v3/services/loadServicesPage';
import { ServicesPageClient } from '@/v3/services/ServicesPageClient';
import { requireV3User } from '@/v3/signin/gate';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export const metadata: Metadata = { title: 'Services' };

// Access and the list are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

/**
 * The gate runs first and decides who may read anything. The page bar shows at once; the list and
 * the templates (a Rock read per template, so the slow half) are read together and stream in
 * separately (SPEC 14.3 C13 keeps loading.tsx as the first frame of the tap). Templates are read for
 * planners only: the same answer the list gives for who may plan.
 *
 * runsheet#455: with RSVP_LINK_ENABLED, a link from RSVP (campus, date, time, type) that names exactly
 * one runsheet in the person's list opens it. Anything else is the list, on that campus.
 */
export default async function ServicesPage({ searchParams }: { searchParams: Promise<ArrivalQuery> }) {
  // Before the session is read, as in the layout.
  const readAt = new Date().toISOString();
  const query = await searchParams;
  const arrivals = rsvpLinkEnabled();
  // Signed out, sign-in comes back to the whole arrival address.
  const user = await requireV3User(arrivals ? arrivalReturnPath(query) : '/services');
  const data = loadServicesList(user, query.campus);
  if (arrivals && query.time) {
    const channelId = arrivalChannelId((await data).groups, query);
    if (channelId !== null) redirect(`/services/${channelId}`);
  }
  const templates = plannerCampuses(user).length > 0 ? loadServicesTemplates() : { templates: [] };
  const awaitingShown = isAwaitingShown((await cookies()).get(AWAITING_COOKIE)?.value);
  return (
    <ServicesPageClient
      stamp={viewerStamp(user)}
      readAt={readAt}
      awaitingShown={awaitingShown}
      data={data}
      templates={templates}
      eventAccess={eventAccess(user)}
      global={hasGlobalAccess(user) ? { data: loadGlobalList(user), actions: { createGlobalRunsheet } } : null}
      serviceActions={{ getScheduleChoices, createService, getBatchOptions, createBatch }}
      templateActions={{ createTemplate, updateTemplateSettings, duplicateTemplate, deleteTemplate }}
    />
  );
}
