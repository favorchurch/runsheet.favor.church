import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { WordsScene } from './s671WordsScreens';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const load = () => import('./s671WordsScreens');
const scene = (name: WordsScene): ComponentType => dynamic(() => load().then((m) => ({ default: () => <m.S671WordsScreen scene={name} /> })));

/** Issue 671, the small bar beside the selected words, for /dev/v3/S671-words*: one scene for each of its pictures. */
export const s671WordsFixtures: Record<string, ComponentType> = {
  'S671-words': scene('words'),
  'S671-words-more': scene('more'),
  'S671-words-colour': scene('colour'),
  'S671-words-link': scene('link'),
  'S671-words-top': scene('top'),
};
