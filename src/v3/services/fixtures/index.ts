import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./ServicesFixtures');
const global = () => import('./GlobalRowFixtures');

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

/**
 * Issue 543 C: Global runsheets in a campus's Services list, /dev/v3/F543-c*. A map of its own, beside the
 * renders of SPEC section 9 above.
 */
export const globalRowFixtures: Record<string, ComponentType> = {
  'F543-c': dynamic(() => global().then((m) => m.GlobalRowsPlanner)),
  'F543-c-classic': withLook('classic', dynamic(() => global().then((m) => m.GlobalRowsPlanner))),
  'F543-c-viewer': dynamic(() => global().then((m) => m.GlobalRowsViewer)),
  'F543-c-brisbane': dynamic(() => global().then((m) => m.GlobalRowsBrisbane)),
  'F543-c-seoul': dynamic(() => global().then((m) => m.GlobalRowsSeoul)),
};
