import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand like the other fixture indexes: the fixtures import a stylesheet, which Jest cannot parse.
const events = () => import('./fixtures');

/** The event form renders (#197) for /dev/v3/[render]. */
export const eventFormFixtures: Record<string, ComponentType> = {
  'cards-event-create': dynamic(() => events().then((m) => m.EventCreateFixture)),
  'cards-event-suggest': dynamic(() => events().then((m) => m.EventSuggestFixture)),
  'cards-event-review': dynamic(() => events().then((m) => m.EventReviewFixture)),
};
