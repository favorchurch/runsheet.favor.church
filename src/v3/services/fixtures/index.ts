import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./ServicesFixtures');

/** Services, New service, New schedule and Templates renders (SPEC section 9) for /dev/v3/[render]. */
export const servicesFixtures: Record<string, ComponentType> = {
  'cards-event-services': dynamic(() => load().then((m) => m.ServicesEventCard)),
  M12: dynamic(() => load().then((m) => m.ServicesList)),
  D04: dynamic(() => load().then((m) => m.ServicesList)),
  M13: dynamic(() => load().then((m) => m.NewServiceError)),
  M46: dynamic(() => load().then((m) => m.NewServiceSchedules)),
  M47: dynamic(() => load().then((m) => m.NewScheduleOneTime)),
  M48: dynamic(() => load().then((m) => m.NewScheduleWeeklyErrors)),
  M49: dynamic(() => load().then((m) => m.NewScheduleRockFailed)),
  M50: dynamic(() => load().then((m) => m.NewServiceNoSchedulePermission)),
  D18: dynamic(() => load().then((m) => m.NewScheduleWeekly)),
  M51: dynamic(() => load().then((m) => m.TemplatesList)),
  M52: dynamic(() => load().then((m) => m.NewTemplate)),
  M53: dynamic(() => load().then((m) => m.TemplateMoreMenuOpen)),
  M54: dynamic(() => load().then((m) => m.TemplateSettings)),
  M55: dynamic(() => load().then((m) => m.TemplateDelete)),
  D19: dynamic(() => load().then((m) => m.ServicesTemplates)),
};
