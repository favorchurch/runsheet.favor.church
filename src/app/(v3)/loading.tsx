import { PageSkeleton } from '@/v3/shell/PageSkeleton';

/** Home while its roster, services and changes are read. Pages below with their own loading state use that. */
export default function HomeLoading() {
  return <PageSkeleton title="Home" />;
}
