import type { Metadata } from 'next';
import '@/v3/events/events.css';
import '@/v3/services/services.css';
import '@/v3/templates/templates.css';
import '@/v3/ui/mini-loading.css';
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
import { hasGlobalAccess, loadGlobalList } from '@/v3/services/global/loadGlobalList';
import { loadServicesList, loadServicesTemplates } from '@/v3/services/loadServicesPage';
import { ServicesPageClient } from '@/v3/services/ServicesPageClient';
import { requireV3User } from '@/v3/signin/gate';

export const metadata: Metadata = { title: 'Services' };

// Access and the list are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

/**
 * The gate runs first and decides who may read anything. The page bar shows at once; the list and
 * the templates (a Rock read per template, so the slow half) are read together and stream in
 * separately (SPEC 14.3 C13 keeps loading.tsx as the first frame of the tap). Templates are read for
 * planners only: the same answer the list gives for who may plan.
 */
export default async function ServicesPage({ searchParams }: { searchParams: Promise<{ campus?: string | string[] }> }) {
  const user = await requireV3User('/services');
  const { campus } = await searchParams;
  const templates = plannerCampuses(user).length > 0 ? loadServicesTemplates() : { templates: [] };
  return (
    <ServicesPageClient
      data={loadServicesList(user, campus)}
      templates={templates}
      eventAccess={eventAccess(user)}
      global={hasGlobalAccess(user) ? { data: loadGlobalList(user), actions: { createGlobalRunsheet } } : null}
      serviceActions={{ getScheduleChoices, createService, getBatchOptions, createBatch }}
      templateActions={{ createTemplate, updateTemplateSettings, duplicateTemplate, deleteTemplate }}
    />
  );
}
