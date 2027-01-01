'use client';

import { FilterLineWaiting } from '@/v3/services/filter/FilterLine';
import { PageSkeleton } from '@/v3/shell/PageSkeleton';

/**
 * The Services list while it loads, wherever it is waited for: its campus line and filter line keep their place
 * (SPEC 14.21 T3, issue 543 B). services.css may not be there yet, so skeleton.css draws the filter line.
 */
export function ServicesSkeleton() {
  return <PageSkeleton title="Services" campusLine pageClassName="v3-svcs v3-ar-svcs" beforeList={<FilterLineWaiting />} />;
}
