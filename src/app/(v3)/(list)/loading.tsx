import { ServicesSkeleton } from '@/v3/arrival/skeleton/ServicesSkeleton';
import '@/v3/services/services.css';

/** The list has its own route group, so that a tap on a runsheet never shows these shapes (issue 644). */
export default function ServicesLoading() {
  return <ServicesSkeleton />;
}
