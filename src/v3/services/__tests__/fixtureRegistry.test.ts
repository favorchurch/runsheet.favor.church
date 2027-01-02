import { fixtureRegistry } from '@/v3/fixtures/registry';
import { shellFixtures } from '@/v3/shell/fixtures';
import { workspaceFixtures } from '@/v3/workspace/fixtures';
import { actionFixtures } from '@/v3/actions/fixtures';
import { awarenessFixtures } from '@/v3/awareness/fixtures';
import { historyFixtures } from '@/v3/history/fixtures';
import { editorFixtures, editorMotionFixtures } from '@/v3/editor/fixtures';
import { runsheetTabFixtures } from '@/v3/runsheet-tab/fixtures';
import { keyboardBarFixtures, liveEditFixtures, workspaceMotionFixtures } from '@/v3/live-edit/fixtures';
import { offlineFixtures } from '@/v3/offline/fixtures';
import { bulkFixtures } from '@/v3/bulk/fixtures';
import { globalRowFixtures, servicesFixtures } from '@/v3/services/fixtures';
import { awaitingFixtures } from '@/v3/services/fixtures/awaiting';
import { servicesFilterFixtures } from '@/v3/services/fixtures/filter';
import { globalServicesFixtures } from '@/v3/services/fixtures/global';
import { batchFixtures } from '@/v3/batch/fixtures';
import { homeRosterFixtures } from '@/v3/home/fixtureIndex';
import { lookFixtures } from '@/v3/fixtures/look';
import { rev5Fixtures } from '@/v3/fixtures/gallery/rev5';
import { recoveryFixtures } from '@/v3/recovery/fixtureIndex';
import { motionFixtures } from '@/v3/motion/fixtures';
import { reorderFixtures } from '@/v3/live-edit/fixtures';
import { uiFixtures } from '@/v3/ui/fixtures';
import { eventFormFixtures } from '@/v3/events/fixtureIndex';
import { rosterLeaderFixtures } from '@/v3/roster/leader/fixtureIndex';
import { rosterLeaderEditFixtures } from '@/v3/roster/leader/edit/fixtureIndex';
import { rosterViewerFixtures } from '@/v3/roster/viewer/fixtureIndex';
import { n267Fixtures } from '@/v3/fixtures/gallery/n267';
import { u318Fixtures } from '@/v3/offline/fixtures';
import { keyRoleFixtures } from '@/v3/workspace/fixtures/keyRoles';
import { keyRolesStripFixtures } from '@/v3/workspace/fixtures/keyRolesStrip';
import { bridgeFixtures } from '@/v3/fixtures/bridge';
import { photoFixtures } from '@/v3/roster/photoFixtures/fixtureIndex';
import { applyFixtures } from '@/v3/apply/fixtures';
import { sectionReadFixtures } from '@/v3/sections/read/fixtures';
import { sectionCompareFixtures } from '@/v3/sections/compare/fixtures';
import { welcomeFixtures } from '@/v3/fixtures/look/welcome';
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
import { songsFixtures } from '@/v3/songs/fixtures/fixtureIndex';

describe('fixture registry', () => {
  const sources: Record<string, Record<string, unknown>> = {
    gallery: { primitives: 1, D16: 1 },
    shellFixtures,
    workspaceFixtures,
    actionFixtures,
    awarenessFixtures,
    historyFixtures,
    editorFixtures,
    runsheetTabFixtures,
    liveEditFixtures,
    keyboardBarFixtures,
    offlineFixtures,
    bulkFixtures,
    servicesFixtures,
    globalServicesFixtures,
    batchFixtures,
    homeRosterFixtures,
    lookFixtures,
    rev5Fixtures,
    recoveryFixtures,
    motionFixtures,
    workspaceMotionFixtures,
    editorMotionFixtures,
    reorderFixtures,
    uiFixtures,
    eventFormFixtures,
    rosterLeaderFixtures,
    rosterLeaderEditFixtures,
    rosterViewerFixtures,
    n267Fixtures,
    u318Fixtures,
    keyRoleFixtures,
    keyRolesStripFixtures,
    bridgeFixtures,
    photoFixtures,
    applyFixtures,
    sectionReadFixtures,
    sectionCompareFixtures,
    welcomeFixtures,
    sectionTimelineFixtures,
    sectionSheetFixtures,
    leaveFixtures,
    draftUiFixtures,
    saveCancelCardsFixtures,
    saveCancelTableFixtures,
    serviceTabsFixtures,
    sectionTableFixtures,
    servicesFilterFixtures,
    awaitingFixtures,
    prepFixtures,
    globalRowFixtures,
    arrivalSkeletonFixtures,
    arrivalHomeFixtures,
    arrivalRunsheetFixtures,
    songsFixtures,
  };

  it('gives every render id to exactly one fixture map', () => {
    const owners = new Map<string, string[]>();
    for (const [name, map] of Object.entries(sources)) {
      for (const id of Object.keys(map)) owners.set(id, [...(owners.get(id) ?? []), name]);
    }
    const shared = [...owners].filter(([, names]) => names.length > 1);
    expect(shared).toEqual([]);
    expect(Object.keys(fixtureRegistry).sort()).toEqual([...owners.keys()].sort());
  });

  it('serves the workspace motion renders MG-01 to MG-06, MG-17, MG-39 to MG-42, MG-47 and MG-48', () => {
    const ids = ['MG-01', 'MG-02', 'MG-03', 'MG-04', 'MG-05', 'MG-06', 'MG-17', 'MG-39', 'MG-40', 'MG-41', 'MG-42', 'MG-47', 'MG-48'];
    expect(Object.keys(workspaceMotionFixtures).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(fixtureRegistry[id]).toBe(workspaceMotionFixtures[id]);
  });

  it('serves the editor motion renders MG-32 to MG-34, MG-D6, MG-T3 and the gallery-only MG-T3-mid', () => {
    const ids = ['MG-32', 'MG-33', 'MG-34', 'MG-D6', 'MG-T3', 'MG-T3-mid'];
    expect(Object.keys(editorMotionFixtures).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(fixtureRegistry[id]).toBe(editorMotionFixtures[id]);
  });

  it('serves the reordering renders MG-07 to MG-16, MG-18, MG-43, MG-46 and MG-D1 to MG-D4', () => {
    const ids = [
      ...['07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '18', '43', '46'].map((n) => `MG-${n}`),
      ...['D1', 'D2', 'D3', 'D4'].map((n) => `MG-${n}`),
    ];
    expect(Object.keys(reorderFixtures).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(fixtureRegistry[id]).toBe(reorderFixtures[id]);
  });

  it('serves the event form renders cards-event-create, cards-event-suggest and cards-event-review', () => {
    const ids = ['cards-event-create', 'cards-event-suggest', 'cards-event-review'];
    expect(Object.keys(eventFormFixtures).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(fixtureRegistry[id]).toBe(eventFormFixtures[id]);
  });

  it('serves the leader roster renders the visual gate captures', () => {
    for (const id of ['RL-team-phone', 'RL-team-desktop', 'RL-member-phone', 'RL-beside', 'RL-volunteer']) {
      expect(rosterLeaderFixtures[id]).toBeDefined();
      expect(fixtureRegistry[id]).toBe(rosterLeaderFixtures[id]);
    }
  });

  it('serves the leader editor renders the visual gate captures', () => {
    expect(Object.keys(rosterLeaderEditFixtures)).toEqual(expect.arrayContaining(['RL-picker', 'RL-picker-warning', 'RL-actions', 'RL-move', 'RL-saving', 'RL-write-refused', 'RL-quick-picker', 'RL-quick-actions', 'RL-team-editing', 'RL-member-editing', 'RL-member-blackout', 'RL-independent', 'FR-saving-member', 'FR-failures', 'FR-removing', 'FR-moving', 'FR-leaving-member']));
    for (const [id, screen] of Object.entries(rosterLeaderEditFixtures)) expect(fixtureRegistry[id]).toBe(screen);
  });

  it('serves the read-only Team grid renders V335-vol1 to V335-mine', () => {
    const ids = ['V335-vol1', 'V335-vol2', 'V335-staff', 'V335-leader', 'V335-next', 'V335-prev', 'V335-loading', 'V335-empty', 'V335-error', 'V335-offline', 'V335-mine'];
    expect(Object.keys(rosterViewerFixtures).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(fixtureRegistry[id]).toBe(rosterViewerFixtures[id]);
  });

  it('serves the contextual Runsheet tab renders N267-services, -upcoming, -live, -ended and the collapsed rails', () => {
    const ids = ['N267-services', 'N267-upcoming', 'N267-live', 'N267-ended', 'N267-live-collapsed', 'N267-upcoming-collapsed', 'N356-roster-live', 'N356-services-live'];
    expect(Object.keys(n267Fixtures).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      expect(n267Fixtures[id]).toBeDefined();
      expect(fixtureRegistry[id]).toBe(n267Fixtures[id]);
    }
  });

  it('serves every Global render of the 286 coverage map as G286-<id>', () => {
    const ids = [
      ...['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M09', 'M10', 'M11', 'M13'],
      ...['M16', 'M17', 'M18', 'M19', 'M20', 'M21', 'M22', 'M23', 'M24'],
      ...['D01', 'D02', 'D03', 'D04', 'D08', 'D10', 'T01'],
    ].map((id) => `G286-${id}`);
    expect(Object.keys(globalServicesFixtures).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(fixtureRegistry[id]).toBe(globalServicesFixtures[id]);
  });

  it('serves the services renders from the services fixtures', () => {
    for (const [id, screen] of Object.entries(servicesFixtures)) expect(fixtureRegistry[id]).toBe(screen);
  });

  it('serves the Global Timeline with unlinked key roles as R422-global-timeline', () => {
    expect(workspaceFixtures['R422-global-timeline']).toBeDefined();
    expect(fixtureRegistry['R422-global-timeline']).toBe(workspaceFixtures['R422-global-timeline']);
  });

  it('serves the Undo and Redo renders R307-timeline, -timeline-toggles and the Classic one', () => {
    for (const id of ['R307-timeline', 'R307-timeline-toggles']) {
      expect(workspaceFixtures[id]).toBeDefined();
      expect(fixtureRegistry[id]).toBe(workspaceFixtures[id]);
    }
    expect(lookFixtures['R307-classic-timeline-toggles']).toBeDefined();
    expect(fixtureRegistry['R307-classic-timeline-toggles']).toBe(lookFixtures['R307-classic-timeline-toggles']);
  });

  it('serves the unsaved changes strip fixture', () => {
    expect(u318Fixtures['U318-unsaved-strip']).toBeDefined();
    expect(fixtureRegistry['U318-unsaved-strip']).toBe(u318Fixtures['U318-unsaved-strip']);
  });
});
