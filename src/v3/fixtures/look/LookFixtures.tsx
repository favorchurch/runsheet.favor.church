'use client';

import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import { HomeDayLive } from '@/v3/home/homeDayFixtures';
import { ServicesList } from '@/v3/services/fixtures/ServicesFixtures';
import { RosterDefault } from '@/v3/roster/fixtures';
import { LeaderTeamGrid } from '@/v3/roster/leader/fixtures';
import { SignInSignedOut } from '@/v3/signin/fixtures';
import { TypeControlsStartOpen } from '@/v3/type-controls/TypeControls';
import { R307Screen } from '@/v3/workspace/fixtures/r307';

/** The Sunday timeline, editing on, as in the stamped Classic captures. */
function Timeline({ aa }: { aa: boolean }) {
  return (
    <TypeControlsStartOpen.Provider value={aa}>
      <R6Screen service="sun9b" role="planner" editing />
    </TypeControlsStartOpen.Provider>
  );
}

/** Issue 302 (Green / Classic look, Gold Stamp R2): the stamped captures' screens. The look each shows is set in index.ts. */
export const AaSheetTimeline = () => <Timeline aa />;
export const PlainTimeline = () => <Timeline aa={false} />;
export const Home = HomeDayLive;
export const Services = ServicesList;
export const Roster = RosterDefault;
export const RosterLeaderTeamGrid = LeaderTeamGrid;
export const SignIn = SignInSignedOut;
/** Issue 307: Undo and Redo beside three compare toggles. */
export const UndoToggles = () => <R307Screen toggles />;
