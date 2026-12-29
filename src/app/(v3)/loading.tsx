import { HomeSkeleton } from '@/v3/arrival/skeleton/HomeSkeleton';

/** Home while its roster, services and changes are read. Pages below with their own loading state use that. */
export default function HomeLoading() {
  return <HomeSkeleton />;
}
