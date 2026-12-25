import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand, as the look fixtures are: these import stylesheets, which Jest cannot parse.
const load = () => import('./WelcomeFixtures');
type Screens = Awaited<ReturnType<typeof load>>;

/**
 * Issue 521 (the one-time welcome) for /dev/v3/W521-*: the real Welcome and its opening rule over existing
 * fixture screens. They read and write the browser's real storage keys.
 */
const screens: Record<string, keyof Screens> = {
  'W521-home': 'Home',
  'W521-services': 'Services',
  'W521-roster': 'Roster',
  'W521-home-live': 'HomeLive',
  'W521-home-unknown': 'HomeUnknown',
  'W521-runsheet': 'Runsheet',
};

export const welcomeFixtures: Record<string, ComponentType> = Object.fromEntries(
  Object.entries(screens).map(([id, screen]) => [id, dynamic(() => load().then((m) => m[screen]))]),
);
