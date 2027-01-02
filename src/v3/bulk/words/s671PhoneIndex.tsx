import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { PhoneScene } from './s671PhoneScreens';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const load = () => import('./s671PhoneScreens');
const scene = (name: PhoneScene): ComponentType => dynamic(() => load().then((m) => ({ default: () => <m.S671PhoneScreen scene={name} /> })));

/** Issue 671, G and H: the tools for the selected words in the cell bar on a phone, for /dev/v3/S671-phone*: one scene for each picture. R3-1 adds the gap pictures (the words above the cell bar, before the swatches open). */
export const s671PhoneFixtures: Record<string, ComponentType> = {
  'S671-phone': scene('cell'),
  'S671-phone-words': scene('words'),
  'S671-phone-colour': scene('colour'),
  'S671-phone-link': scene('link'),
  'S671-phone-large': scene('large'),
  'S671-phone-end': scene('end'),
  'S671-phone-gap-mc1': scene('gap-mc1'),
  'S671-phone-gap-sermon': scene('gap-sermon'),
};
