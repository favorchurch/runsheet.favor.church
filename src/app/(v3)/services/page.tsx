import type { Metadata } from 'next';
import '@/v3/services/services.css';
import '@/v3/templates/templates.css';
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
import { loadServicesPage } from '@/v3/services/loadServicesPage';
import { ServicesPageClient } from '@/v3/services/ServicesPageClient';
import { requireV3User } from '@/v3/signin/gate';

export const metadata: Metadata = { title: 'Services' };

// Access and the list are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

export default async function ServicesPage() {
  const user = await requireV3User('/services');
  const data = await loadServicesPage(user);
  return (
    <ServicesPageClient
      data={data}
      eventAccess={eventAccess(user)}
      serviceActions={{ getScheduleChoices, createService, getBatchOptions, createBatch }}
      templateActions={{ createTemplate, updateTemplateSettings, duplicateTemplate, deleteTemplate }}
    />
  );
}
