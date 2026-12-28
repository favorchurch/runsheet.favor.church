import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';
import type { R6Options } from '@/v3/live-edit/fixtures/screens';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const scene = (prep: NonNullable<R6Options['prep']>, more: R6Options = {}): ComponentType =>
  dynamic(() => import('@/v3/live-edit/fixtures/screens').then((m) => ({ default: () => createElement(m.R6Screen, { clock: 'before', ...more, prep }) })));
const global = (who: 'volunteer' | 'brisbaneEditor', open = false): ComponentType =>
  dynamic(() => import('@/v3/workspace/fixtures/global').then((m) => ({ default: () => createElement(m.GlobalRundown, { who, prep: { sheet: open ? {} : undefined } }) })));

const EARLIER = '07:30';

/** Issue 543 D (Prep start) renders for /dev/v3/F543-d*, named as the stamped pictures are. */
export const prepFixtures: Record<string, ComponentType> = {
  'F543-d': scene({}),
  'F543-d-classic': withLook('classic', scene({})),
  'F543-d-sheet': scene({ sheet: {} }),
  'F543-d-earlier': scene({ sheet: { typed: EARLIER } }),
  'F543-d-after': scene({ sheet: { typed: '09:30' } }),
  'F543-d-zero': scene({ sheet: { typed: '09:00' } }),
  'F543-d-saving': scene({ sheet: { typed: EARLIER, pose: 'saving' } }),
  'F543-d-fail': scene({ sheet: { typed: EARLIER, pose: 'failed' } }),
  'F543-d-theirs': scene({ start: 7 * 60 + 45, sheet: { typed: EARLIER, clash: { by: 'Paolo Reyes', start: 7 * 60 + 45 } } }),
  'F543-d-leaving': scene({ sheet: { typed: EARLIER, pose: 'asking' } }),
  'F543-d-table': scene({}, { bulk: true }),
  'F543-d-viewer': scene({}, { role: 'volunteer' }),
  'F543-d-offline': scene({}, { offline: true }),
  'F543-d-midnight': scene({}, { service: 'nye' }),
  'F543-d-midnight-sheet': scene({ sheet: { typed: '22:45' } }, { service: 'nye' }),
  'F543-d-live-read': scene({}, { clock: 'during', top: true }),
  'F543-d-live': scene({ sheet: { typed: '08:10' } }, { clock: 'during', editing: true }),
  'F543-d-template': scene({}, { service: 't1' }),
  'F543-d-global': global('volunteer'),
  'F543-d-global-sheet': global('brisbaneEditor', true),
  // Set in the classic editor, 13 hours before the event: as it opens, and with another time that is too early.
  'F543-d-long': scene({ start: 3 * 60, sheet: {} }, { service: 'sun16' }),
  'F543-d-long-changed': scene({ start: 3 * 60, sheet: { typed: '03:30' } }, { service: 'sun16' }),
  // For the checks alone: sections on in the Table, a typed time the device keeps, and saves that do not go well.
  'F543-d-sections-table': scene({}, { bulk: true, sections: 'before', sectionsOn: true }),
  'F543-d-kept': scene({ personId: 7 }),
  'F543-d-clash': scene({ personId: 7, answer: 'clash' }),
  'F543-d-unsure': scene({ personId: 7, answer: 'unsure' }),
};
