import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import the shell's stylesheet, which Jest cannot parse.
const screens = () => import('./LeaveFixtures');

/**
 * The leave guard on a plain screen (issue 542): S542-leave has a field to change and every way out,
 * S542-leave-other is where they lead. The dialog is plain: the real one is another part's.
 */
export const leaveFixtures: Record<string, ComponentType> = {
  'S542-leave': dynamic(() => screens().then((m) => m.LeaveScreenFixture)),
  'S542-leave-other': dynamic(() => screens().then((m) => m.LeaveOtherFixture)),
};
