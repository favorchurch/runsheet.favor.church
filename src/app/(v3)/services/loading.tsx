import { FilterLineWaiting } from '@/v3/services/filter/FilterLine';
import { PageSkeleton } from '@/v3/shell/PageSkeleton';
import '@/v3/services/services.css';

/** Services keeps its campus line and filter line while the list loads (SPEC 14.21 T3, issue 543 B). */
export default function ServicesLoading() {
  return <PageSkeleton title="Services" campusLine pageClassName="v3-svcs" beforeList={<FilterLineWaiting />} />;
}
