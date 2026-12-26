import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./fixtures');

/** Error, not-found and reload-prompt renders for /dev/v3/[render]. */
export const recoveryFixtures: Record<string, ComponentType> = {
  'recovery-page-error': dynamic(() => screens().then((m) => m.RecoveryPageError)),
  'recovery-app-error': dynamic(() => screens().then((m) => m.RecoveryAppError)),
  'recovery-not-found': dynamic(() => screens().then((m) => m.RecoveryNotFound)),
  'recovery-update-prompt': dynamic(() => screens().then((m) => m.RecoveryUpdatePrompt)),
  'recovery-update-prompt-unkept': dynamic(() => screens().then((m) => m.RecoveryUpdatePromptUnkept)),
};
