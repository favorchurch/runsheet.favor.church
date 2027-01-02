import type { ComponentType } from 'react';
import { D16KeyboardFocusRing } from './gallery/D16';
import { PrimitivesGallery } from './gallery/Primitives';
import { runsheetTabFixtures } from '@/v3/runsheet-tab/fixtures';
import { actionFixtures } from '@/v3/actions/fixtures';
import { shellFixtures } from '@/v3/shell/fixtures';
import { globalRowFixtures, servicesFixtures } from '@/v3/services/fixtures';
import { awaitingFixtures } from '@/v3/services/fixtures/awaiting';
import { servicesFilterFixtures } from '@/v3/services/fixtures/filter';
import { globalServicesFixtures } from '@/v3/services/fixtures/global';
import { batchFixtures } from '@/v3/batch/fixtures';
import { workspaceFixtures } from '@/v3/workspace/fixtures';
import { awarenessFixtures } from '@/v3/awareness/fixtures';
import { historyFixtures } from '@/v3/history/fixtures';
import { editorFixtures, editorMotionFixtures } from '@/v3/editor/fixtures';
import { liveEditFixtures, workspaceMotionFixtures } from '@/v3/live-edit/fixtures';
import { offlineFixtures } from '@/v3/offline/fixtures';
import { bulkFixtures } from '@/v3/bulk/fixtures';
import { blockFixtures } from '@/v3/bulk/block/s671BlockIndex';
import { homeRosterFixtures } from '@/v3/home/fixtureIndex';
import { lookFixtures } from './look';
import { welcomeFixtures } from './look/welcome';
import { rev5Fixtures } from './gallery/rev5';
import { n267Fixtures } from './gallery/n267';
import { recoveryFixtures } from '@/v3/recovery/fixtureIndex';
import { motionFixtures } from '@/v3/motion/fixtures';
import { reorderFixtures } from '@/v3/live-edit/fixtures';
import { keyboardBarFixtures } from '@/v3/live-edit/fixtures';
import { uiFixtures } from '@/v3/ui/fixtures';
import { eventFormFixtures } from '@/v3/events/fixtureIndex';
import { rosterLeaderFixtures } from '@/v3/roster/leader/fixtureIndex';
import { rosterLeaderEditFixtures } from '@/v3/roster/leader/edit/fixtureIndex';
import { rosterViewerFixtures } from '@/v3/roster/viewer/fixtureIndex';
import { u318Fixtures } from '@/v3/offline/fixtures';
import { keyRoleFixtures } from '@/v3/workspace/fixtures/keyRoles';
import { keyRolesStripFixtures } from '@/v3/workspace/fixtures/keyRolesStrip';
import { bridgeFixtures } from './bridge';
import { photoFixtures } from '@/v3/roster/photoFixtures/fixtureIndex';
import { applyFixtures } from '@/v3/apply/fixtures';
import { sectionReadFixtures } from '@/v3/sections/read/fixtures';
import { sectionCompareFixtures } from '@/v3/sections/compare/fixtures';
import { sectionTimelineFixtures } from '@/v3/sections/timeline/fixtures';
import { sectionSheetFixtures } from '@/v3/sections/sheet/fixtures';
import { leaveFixtures } from '@/v3/draft/leave/fixtures';
import { draftUiFixtures } from '@/v3/draft/ui/fixtures';
import { saveCancelCardsFixtures } from '@/v3/workspace/fixtures/saveCancel';
import { saveCancelTableFixtures } from '@/v3/workspace/fixtures/saveCancel/table';
import { serviceTabsFixtures } from '@/v3/service-day/fixtures';
import { sectionTableFixtures } from '@/v3/sections/bulk/fixtures';
import { prepFixtures } from '@/v3/prep/fixtures';
import { arrivalSkeletonFixtures } from '@/v3/arrival/skeleton/fixtureIndex';
import { arrivalHomeFixtures } from '@/v3/arrival/home/fixtureIndex';
import { arrivalRunsheetFixtures } from '@/v3/arrival/runsheet/fixtureIndex';
import { resetFixtures } from '@/v3/reset/fixtures';
import { s671PhoneFixtures } from '@/v3/bulk/words/s671PhoneIndex';
import { s671WordsFixtures } from '@/v3/bulk/words/s671WordsIndex';
import { songsFixtures } from '@/v3/songs/fixtures/fixtureIndex';

/**
 * Render id (SPEC section 9, e.g. "D16") -> fixture screen for /dev/v3/[render].
 * Fixture screens take no props from the route: they render from fixture data only and never
 * call server actions or Rock. Shared registry: add your own entries, one per line, and leave
 * other entries untouched.
 */
export const fixtureRegistry: Record<string, ComponentType> = {
  primitives: PrimitivesGallery,
  D16: D16KeyboardFocusRing,
  ...shellFixtures,
  ...servicesFixtures,
  ...globalServicesFixtures,
  ...batchFixtures,
  ...workspaceFixtures,
  ...actionFixtures,
  ...awarenessFixtures,
  ...historyFixtures,
  ...editorFixtures,
  ...runsheetTabFixtures,
  ...liveEditFixtures,
  ...offlineFixtures,
  ...bulkFixtures,
  ...blockFixtures,
  ...homeRosterFixtures,
  ...lookFixtures,
  ...rev5Fixtures,
  ...recoveryFixtures,
  ...motionFixtures,
  ...workspaceMotionFixtures,
  ...editorMotionFixtures,
  ...reorderFixtures,
  ...uiFixtures,
  ...eventFormFixtures,
  ...rosterLeaderFixtures,
  ...rosterLeaderEditFixtures,
  ...rosterViewerFixtures,
  ...n267Fixtures,
  ...u318Fixtures,
  ...keyRoleFixtures,
  ...keyRolesStripFixtures,
  ...bridgeFixtures,
  ...photoFixtures,
  ...applyFixtures,
  ...sectionReadFixtures,
  ...sectionCompareFixtures,
  ...welcomeFixtures,
  ...sectionTimelineFixtures,
  ...sectionSheetFixtures,
  ...leaveFixtures,
  ...draftUiFixtures,
  ...saveCancelCardsFixtures,
  ...saveCancelTableFixtures,
  ...serviceTabsFixtures,
  ...sectionTableFixtures,
  ...servicesFilterFixtures,
  ...awaitingFixtures,
  ...prepFixtures,
  ...globalRowFixtures,
  ...arrivalSkeletonFixtures,
  ...arrivalHomeFixtures,
  ...arrivalRunsheetFixtures,
  ...resetFixtures,
  ...s671PhoneFixtures,
  ...s671WordsFixtures,
  ...songsFixtures,
  ...keyboardBarFixtures,
};
