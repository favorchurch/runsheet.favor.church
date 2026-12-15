import { PageSkeleton } from '@/v3/shell/PageSkeleton';

/** Services keeps its campus line while the list loads (SPEC 14.21 T3). */
export default function ServicesLoading() {
  return <PageSkeleton title="Services" campusLine />;
}
