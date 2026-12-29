import { HomeWaiting } from '@/v3/arrival/home/HomeArrival';

/** Home while its roster, services and changes are read. Pages below with their own loading state use that. */
export default function HomeLoading() {
  return <HomeWaiting />;
}
