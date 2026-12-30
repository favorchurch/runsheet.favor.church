import { describe, expect, it } from '@jest/globals';
import {
  GROW_CLASS_NIGHT_TEMPLATE_GUIDS,
  canEditGlobalRunsheet,
  canEditRunsheetChannel,
  canEditRunsheetTitle,
  canViewGlobalOccurrence,
  canViewGlobalRunsheet,
  canViewRunsheetChannel,
  hasBlanketGlobalView,
  runsheetEditCampuses,
  runsheetHomeCampus,
} from './runsheetChannelAccess';
import { globalRunsheetGuid } from './v3/global/identity';
import type { GrowSchedule } from './growRunsheets';

const grow: GrowSchedule[] = [{ id: 477, name: 'MNL Grow - Bible Essentials', iCalendarContent: '' }];
const GROW_TITLE = 'MNL Grow - Bible Essentials // September 29, 2026 // 7PM';
const OTHER_GROW = 'MNL Grow - Bible Essentials // October 6, 2026 // 7PM';
const SUNDAY = 'MNL Crowne // September 27, 2026 // 3PM';

describe('canViewRunsheetChannel', () => {
  it('keeps campus access for existing viewers, except Kids and Grow', () => {
    const s = { rolesMap: { viewer: ['1'] }, access: { runsheetCampuses: ['MNL'] } };
    expect(canViewRunsheetChannel(s, SUNDAY, grow)).toBe(true);
    expect(canViewRunsheetChannel(s, GROW_TITLE, grow)).toBe(false);
  });

  it('lets a Grow editor view every Grow runsheet but nothing else', () => {
    const s = { rolesMap: { growEditor: ['19108'] }, contact: { campusId: 1 }, access: { runsheetCampuses: [] } };
    expect(canViewRunsheetChannel(s, GROW_TITLE, grow)).toBe(true);
    expect(canViewRunsheetChannel(s, SUNDAY, grow)).toBe(false);
  });

  it('lets a rostered viewer see only their occurrence', () => {
    const s = { rolesMap: { growViewer: ['477:2026-09-29'] }, contact: { campusId: 1 }, access: { runsheetCampuses: [] } };
    expect(canViewRunsheetChannel(s, GROW_TITLE, grow)).toBe(true);
    expect(canViewRunsheetChannel(s, OTHER_GROW, grow)).toBe(false);
    expect(canViewRunsheetChannel(s, SUNDAY, grow)).toBe(false);
  });

  it('denies a session with no roles', () => {
    expect(canViewRunsheetChannel({ rolesMap: {}, access: { runsheetCampuses: ['MNL'] } }, SUNDAY, grow)).toBe(false);
  });
});

describe('canEditRunsheetChannel', () => {
  it('keeps campus editing for existing editors', () => {
    const s = { rolesMap: { editor: ['1'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] } };
    expect(canEditRunsheetChannel(s, SUNDAY, grow)).toBe(true);
  });

  it('adds Grow editing on top of other access', () => {
    const s = { rolesMap: { viewer: ['1'], growEditor: ['19108'] }, contact: { campusId: 1 }, access: { runsheetCampuses: ['MNL'] } };
    expect(canEditRunsheetChannel(s, GROW_TITLE, grow)).toBe(true);
    expect(canEditRunsheetChannel(s, SUNDAY, grow)).toBe(false);
  });

  it('never lets a Grow viewer edit', () => {
    const s = { rolesMap: { growViewer: ['477:2026-09-29'] }, access: { runsheetCampuses: [] } };
    expect(canEditRunsheetChannel(s, GROW_TITLE, grow)).toBe(false);
  });
});

describe('rostered-only view', () => {
  const rostered = { rolesMap: { rosteredViewer: ['MNL:2026-09-27:15:00:00'] }, contact: { campusId: 1 }, access: { runsheetCampuses: [] } };

  it('shows the exact rostered campus, date and time', () => {
    expect(canViewRunsheetChannel(rostered, SUNDAY, grow)).toBe(true);
  });

  it('hides other times, dates and campuses', () => {
    expect(canViewRunsheetChannel(rostered, 'MNL Crowne // September 27, 2026 // 5PM', grow)).toBe(false);
    expect(canViewRunsheetChannel(rostered, 'MNL Crowne // October 4, 2026 // 3PM', grow)).toBe(false);
    expect(canViewRunsheetChannel(rostered, 'BNE Chapel // September 27, 2026 // 3PM', grow)).toBe(false);
  });

  it('never opens a Grow runsheet in the same slot', () => {
    expect(canViewRunsheetChannel(rostered, 'MNL Grow - Build x FDNA // September 27, 2026 // 3PM', grow)).toBe(false);
    expect(canViewRunsheetChannel(rostered, 'MNL Grow - Build x FDNA // September 27, 2026 // 3PM', [])).toBe(false);
  });

  it('never lets a rostered volunteer edit', () => {
    expect(canEditRunsheetChannel(rostered, SUNDAY, grow)).toBe(false);
  });

  it('gives an Events Team viewer campus-wide view but no edit', () => {
    const events = { rolesMap: { viewer: ['19109'] }, access: { runsheetCampuses: ['MNL'] } };
    expect(canViewRunsheetChannel(events, 'MNL Crowne // October 4, 2026 // 5PM', grow)).toBe(true);
    expect(canEditRunsheetChannel(events, SUNDAY, grow)).toBe(false);
  });
});

describe('separate edit and view campuses', () => {
  const BNE_SUNDAY = 'BNE Chapel // September 27, 2026 // 10AM';
  // MNL staff who is also a GLB Department Admin: views everywhere, edits MNL.
  const mixed = {
    rolesMap: { editor: ['900'], viewer: ['900', '103375'] },
    access: { runsheetCampuses: ['MNL', 'ALL'], runsheetEditCampuses: ['MNL'] },
  };

  it('views every campus but edits only the edit campuses', () => {
    expect(canViewRunsheetChannel(mixed, BNE_SUNDAY, grow)).toBe(true);
    expect(canEditRunsheetChannel(mixed, SUNDAY, grow)).toBe(true);
    expect(canEditRunsheetChannel(mixed, BNE_SUNDAY, grow)).toBe(false);
    expect(canEditRunsheetTitle(mixed, SUNDAY)).toBe(true);
    expect(canEditRunsheetTitle(mixed, BNE_SUNDAY)).toBe(false);
  });

  it('fails closed for sessions without runsheetEditCampuses instead of editing the view campuses', () => {
    const legacy = { rolesMap: { editor: ['900'] }, access: { runsheetCampuses: ['MNL'] } };
    expect(canEditRunsheetChannel(legacy, SUNDAY, grow)).toBe(false);
    expect(canEditRunsheetChannel({ rolesMap: { editor: ['900'] } }, SUNDAY, grow)).toBe(false);
    // Viewing is unaffected.
    expect(canViewRunsheetChannel(legacy, SUNDAY, grow)).toBe(true);
  });

  it('lets a Grow-only editor edit Grow-looking titles only', () => {
    const s = { rolesMap: { growEditor: ['19108'] }, contact: { campusId: 1 }, access: { runsheetCampuses: [] } };
    expect(canEditRunsheetTitle(s, GROW_TITLE)).toBe(true);
    expect(canEditRunsheetTitle(s, SUNDAY)).toBe(false);
  });
});

describe('widened edit access (Rico 2026-12-20), own campus only', () => {
  const BNE_SUNDAY = 'BNE Chapel // September 27, 2026 // 10AM';
  const SEL_SUNDAY = 'SEL Sunday // September 27, 2026 // 11AM';

  it('lets an MNL Events Team member edit MNL runsheets but not another campus', () => {
    const member = {
      rolesMap: { editor: ['19109'], viewer: ['19109'] },
      contact: { campusId: 1 },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], teamRunsheetCampuses: ['MNL'] },
    };
    expect(canEditRunsheetChannel(member, SUNDAY, grow)).toBe(true);
    expect(canEditRunsheetTitle(member, SUNDAY)).toBe(true);
    expect(canEditRunsheetChannel(member, BNE_SUNDAY, grow)).toBe(false);
    expect(canEditRunsheetChannel(member, SEL_SUNDAY, grow)).toBe(false);
    expect(canViewRunsheetChannel(member, BNE_SUNDAY, grow)).toBe(false);
  });

  it('keeps an Events Team member whose home campus is elsewhere from editing the team campus', () => {
    const member = {
      rolesMap: { editor: ['19109'], viewer: ['19109'] },
      contact: { campusId: 2 },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    };
    expect(canEditRunsheetChannel(member, SUNDAY, grow)).toBe(false);
    expect(canEditRunsheetChannel(member, BNE_SUNDAY, grow)).toBe(false);
  });

  it('uses the staff campus as home for staff whose Rock primary campus is Global', () => {
    const staff = {
      rolesMap: { editor: ['32894'], viewer: ['32894'] },
      contact: { campusId: 5 },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], staffHomeCampus: 'MNL' },
    };
    expect(runsheetHomeCampus(staff)).toBe('MNL');
    expect(runsheetEditCampuses(staff)).toEqual(['MNL']);
    expect(canEditRunsheetChannel(staff, SUNDAY, grow)).toBe(true);
    expect(canEditRunsheetChannel(staff, BNE_SUNDAY, grow)).toBe(false);
    expect(canViewRunsheetChannel(staff, BNE_SUNDAY, grow)).toBe(false);
  });

  it('uses the staff campus as home for staff with no Rock primary campus', () => {
    const staff = {
      rolesMap: { editor: ['32899'] },
      contact: { campusId: null },
      access: { runsheetCampuses: ['BNE'], runsheetEditCampuses: ['BNE'], staffHomeCampus: 'BNE' },
    };
    expect(canEditRunsheetChannel(staff, BNE_SUNDAY, grow)).toBe(true);
    expect(canEditRunsheetChannel(staff, SUNDAY, grow)).toBe(false);
  });

  it('never lets the staff campus override a known primary campus', () => {
    const staff = {
      rolesMap: { editor: ['32894'] },
      contact: { campusId: 2 },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], staffHomeCampus: 'MNL' },
    };
    expect(runsheetHomeCampus(staff)).toBe('BNE');
    expect(canEditRunsheetChannel(staff, SUNDAY, grow)).toBe(false);
  });

  it('ignores an unknown staff campus code', () => {
    const staff = {
      rolesMap: { editor: ['32894'] },
      contact: { campusId: 5 },
      access: { runsheetCampuses: ['ALLX'], runsheetEditCampuses: ['ALLX'], staffHomeCampus: 'ALLX' },
    };
    expect(runsheetHomeCampus(staff)).toBeNull();
    expect(canEditRunsheetChannel(staff, SUNDAY, grow)).toBe(false);
  });

  it('still fails closed for a non-staff person with a Global primary campus', () => {
    const member = {
      rolesMap: { editor: ['19109'] },
      contact: { campusId: 5 },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    };
    expect(runsheetHomeCampus(member)).toBeNull();
    expect(canEditRunsheetChannel(member, SUNDAY, grow)).toBe(false);
  });
});

describe('runsheetChannelAccess with sparse sessions', () => {
  it('reports no edit campuses for a session without access data', () => {
    expect(runsheetEditCampuses({ rolesMap: { editor: ['1'] } })).toEqual([]);
    expect(runsheetEditCampuses(null)).toEqual([]);
  });

  it('denies a Grow title to a session with no Grow roles at all', () => {
    expect(canViewRunsheetChannel({ rolesMap: {}, access: { runsheetCampuses: [] } }, GROW_TITLE, grow)).toBe(false);
  });

  it('denies a Sunday title to a session with no rostered-viewer role', () => {
    expect(canViewRunsheetChannel({ rolesMap: { growViewer: ['477:2026-09-29'] } }, SUNDAY, grow)).toBe(false);
  });

  it('fails closed on a Grow-looking title that matches no known schedule', () => {
    const s = { rolesMap: { rosteredViewer: ['MNL:2026-09-27:15:00:00'] }, contact: { campusId: 1 }, access: { runsheetCampuses: [] } };
    expect(canViewRunsheetChannel(s, 'MNL Grow Unknown // September 27, 2026 // 3PM', grow)).toBe(false);
  });
});


describe('strict campus identity boundary (#100, decision A)', () => {
  const bne = 'BNE Chapel // September 27, 2026 // 3PM';
  const mnlRosterKey = 'MNL:2026-09-27:15:00:00';
  const bneRosterKey = 'BNE:2026-09-27:15:00:00';

  it('preserves own-campus rostered view but rejects an explicit cross-campus roster', () => {
    const s = {
      contact: { campusId: 1 },
      rolesMap: { rosteredViewer: [mnlRosterKey, bneRosterKey] },
      access: { runsheetCampuses: [] },
    };
    expect(canViewRunsheetChannel(s, SUNDAY, grow)).toBe(true);
    expect(canViewRunsheetChannel(s, bne, grow)).toBe(false);
  });

  it('denies cross-campus Grow and regular editor permissions when home is different', () => {
    const s = {
      contact: { campusId: 2 },
      rolesMap: { growEditor: ['19108'], editor: ['7001'], viewer: ['7001'] },
      access: { runsheetCampuses: ['MNL', 'BNE'], runsheetEditCampuses: ['MNL', 'BNE'] },
    };
    expect(canViewRunsheetChannel(s, GROW_TITLE, grow)).toBe(false);
    expect(canEditRunsheetChannel(s, GROW_TITLE, grow)).toBe(false);
    expect(canViewRunsheetChannel(s, SUNDAY, grow)).toBe(false);
    expect(canEditRunsheetChannel(s, SUNDAY, grow)).toBe(false);
    expect(canViewRunsheetChannel(s, bne, grow)).toBe(true);
    expect(canEditRunsheetChannel(s, bne, grow)).toBe(true);
  });

  it('lets only an explicit Global view tier cross campuses, while preserving edit scope', () => {
    const s = {
      contact: { campusId: 1 },
      rolesMap: { editor: ['7001'], viewer: ['7001'] },
      access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['MNL'] },
    };
    expect(canViewRunsheetChannel(s, bne, grow)).toBe(true);
    expect(canEditRunsheetChannel(s, bne, grow)).toBe(false);
    expect(canEditRunsheetChannel(s, SUNDAY, grow)).toBe(true);
  });

  it('fails closed for unknown, absent, or conflicting campus identity', () => {
    const keys = { rosteredViewer: [mnlRosterKey, bneRosterKey] };
    expect(canViewRunsheetChannel({ rolesMap: keys }, SUNDAY, grow)).toBe(false);
    expect(canViewRunsheetChannel({ rolesMap: keys, contact: { campusId: null }, access: { runsheetCampuses: ['MNL'] } }, SUNDAY, grow)).toBe(false);
    expect(canViewRunsheetChannel({ rolesMap: keys, access: { campusIds: [1, 2], runsheetCampuses: [] } }, SUNDAY, grow)).toBe(false);
    expect(canViewRunsheetChannel({ rolesMap: keys, access: { campusIds: [2], runsheetCampuses: [] } }, SUNDAY, grow)).toBe(false);
    expect(canViewRunsheetChannel({ rolesMap: keys, access: { campusIds: [1], runsheetCampuses: [] } }, SUNDAY, grow)).toBe(true);
  });

  it('does not fall back to view campuses for an old editor session', () => {
    const s = { rolesMap: { editor: ['1'] }, contact: { campusId: 1 }, access: { runsheetCampuses: ['MNL'] } };
    expect(runsheetEditCampuses(s)).toEqual([]);
    expect(canEditRunsheetTitle(s, SUNDAY)).toBe(false);
  });
});

describe('runsheetHomeCampus', () => {
  it('maps primary contact.campusId to trusted rock campus codes', () => {
    expect(runsheetHomeCampus({ contact: { campusId: 1 } })).toBe('MNL');
    expect(runsheetHomeCampus({ contact: { campusId: 2 } })).toBe('BNE');
    expect(runsheetHomeCampus({ contact: { campusId: 3 } })).toBe('SEL');
  });

  it('fails closed on explicit null or unknown contact.campusId', () => {
    expect(runsheetHomeCampus({ contact: { campusId: null } })).toBeNull();
    expect(runsheetHomeCampus({ contact: { campusId: 99 } })).toBeNull();
  });

  it('resolves single campusIds when contact.campusId is undefined', () => {
    expect(runsheetHomeCampus({ access: { campusIds: [1] } })).toBe('MNL');
    expect(runsheetHomeCampus({ access: { campusIds: [2] } })).toBe('BNE');
    expect(runsheetHomeCampus({ access: { campusIds: [3] } })).toBe('SEL');
    expect(runsheetHomeCampus({ access: { campusIds: [1, 1] } })).toBe('MNL');
  });

  it('fails closed on ambiguous or unknown campusIds', () => {
    expect(runsheetHomeCampus({ access: { campusIds: [1, 2] } })).toBeNull();
    expect(runsheetHomeCampus({ access: { campusIds: [99] } })).toBeNull();
    expect(runsheetHomeCampus({ access: { campusIds: [1, 99] } })).toBeNull();
    expect(runsheetHomeCampus({ access: { campusIds: [] } })).toBeNull();
  });

  it('returns null for missing, empty, or unassociated sessions', () => {
    expect(runsheetHomeCampus(null)).toBeNull();
    expect(runsheetHomeCampus(undefined)).toBeNull();
    expect(runsheetHomeCampus({})).toBeNull();
  });

  it('never reads runsheetCampuses to grant or infer a home campus', () => {
    expect(runsheetHomeCampus({ access: { runsheetCampuses: ['MNL'] } })).toBeNull();
    expect(runsheetHomeCampus({ access: { runsheetCampuses: ['ALL'] } })).toBeNull();
    expect(
      runsheetHomeCampus({
        contact: { campusId: 1 },
        access: { runsheetCampuses: ['BNE', 'ALL'] },
      }),
    ).toBe('MNL');
  });
});

describe('Kids and Grow runsheets are team-only', () => {
  const KIDS = 'MNL Kids Church // September 27, 2026 // 9AM';
  const BNE_KIDS = 'BNE Kids // September 27, 2026 // 9AM';
  const YOUTH = 'MNL FY Night // September 25, 2026 // 7PM';
  const OTHER = 'MNL Staff Retreat // September 26, 2026 // 9AM';
  const mnl = { contact: { campusId: 1 } };
  const access = (extra: Record<string, string[]>) => ({
    campusIds: [1],
    runsheetCampuses: ['MNL'],
    runsheetEditCampuses: [] as string[],
    ...extra,
  });

  // A Ministry Team member of some other team: sees the campus, holds no team claim.
  const plain = { ...mnl, rolesMap: { viewer: ['20001'] }, access: access({}) };
  const staff = { ...mnl, rolesMap: { editor: ['32893'], viewer: ['32893'] }, access: access({ runsheetEditCampuses: ['MNL'], teamRunsheetCampuses: ['MNL'] }) };
  const leader = { ...mnl, rolesMap: { viewer: ['20001'] }, access: access({ teamRunsheetCampuses: ['MNL'] }) };
  const kidsTeam = { ...mnl, rolesMap: { viewer: ['19098'] }, access: access({ kidsTeamCampuses: ['MNL'] }) };
  const growTeam = { ...mnl, rolesMap: { viewer: ['19108'] }, access: access({ growTeamCampuses: ['MNL'] }) };

  it('refuses a same-campus plain Ministry Team member Kids and Grow, on view and edit', () => {
    expect(canViewRunsheetChannel(plain, KIDS, grow)).toBe(false);
    expect(canViewRunsheetChannel(plain, GROW_TITLE, grow)).toBe(false);
    expect(canViewRunsheetChannel(plain, OTHER_GROW, grow)).toBe(false);
    expect(canEditRunsheetChannel(plain, KIDS, grow)).toBe(false);
    expect(canEditRunsheetChannel(plain, GROW_TITLE, grow)).toBe(false);
  });

  it('keeps Sunday, Youth and Other open to every Ministry Team member at the campus', () => {
    for (const title of [SUNDAY, YOUTH, OTHER]) expect(canViewRunsheetChannel(plain, title, grow)).toBe(true);
    expect(canViewRunsheetChannel(plain, 'BNE Crowne // September 27, 2026 // 3PM', grow)).toBe(false);
  });

  it.each([
    ['staff, pastor, team leader, department head or events team (a team claim)', leader],
    ['an Org Chart editor', staff],
    ['a global edit group', { rolesMap: { editor: ['32879'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] } }],
  ])('opens Kids and Grow to %s', (_who, s) => {
    expect(canViewRunsheetChannel(s, KIDS, grow)).toBe(true);
    expect(canViewRunsheetChannel(s, GROW_TITLE, grow)).toBe(true);
  });

  it('opens only that campus: a team claim at BNE never opens an MNL Kids runsheet', () => {
    const bneLeader = { contact: { campusId: 2 }, rolesMap: { viewer: ['1'] }, access: { campusIds: [2], runsheetCampuses: ['BNE'], teamRunsheetCampuses: ['BNE'] } };
    expect(canViewRunsheetChannel(bneLeader, BNE_KIDS, grow)).toBe(true);
    expect(canViewRunsheetChannel(bneLeader, KIDS, grow)).toBe(false);
    // A leader elsewhere cannot cross the home campus either.
    const crossLeader = { ...mnl, rolesMap: { viewer: ['1'] }, access: access({ runsheetCampuses: ['MNL', 'BNE'], teamRunsheetCampuses: ['BNE'] }) };
    expect(canViewRunsheetChannel(crossLeader, BNE_KIDS, grow)).toBe(false);
  });

  it('opens Kids, and only Kids, to the campus Kids Ministry Team whether rostered or not', () => {
    expect(canViewRunsheetChannel(kidsTeam, KIDS, grow)).toBe(true);
    expect(canViewRunsheetChannel(kidsTeam, GROW_TITLE, grow)).toBe(false);
    expect(canViewRunsheetChannel(kidsTeam, SUNDAY, grow)).toBe(true);
    expect(canViewRunsheetChannel(kidsTeam, BNE_KIDS, grow)).toBe(false);
  });

  it('opens Grow, and only Grow, to a plain MNL Grow Team member, view only', () => {
    for (const title of [GROW_TITLE, OTHER_GROW, SUNDAY]) expect(canViewRunsheetChannel(growTeam, title, grow)).toBe(true);
    expect(canViewRunsheetChannel(growTeam, KIDS, grow)).toBe(false);
    expect(canEditRunsheetChannel(growTeam, GROW_TITLE, grow)).toBe(false);
    expect(canEditRunsheetChannel(growTeam, OTHER_GROW, grow)).toBe(false);
    expect(canEditRunsheetTitle(growTeam, GROW_TITLE)).toBe(false);
  });

  it('the Grow Team claim is MNL only: it opens no Grow runsheet of another campus', () => {
    const bneGrow = 'BNE Grow - Basics // September 29, 2026 // 7PM';
    expect(canViewRunsheetChannel(growTeam, bneGrow, grow)).toBe(false);
    const bne = { contact: { campusId: 2 }, rolesMap: { viewer: ['1'] }, access: { campusIds: [2], runsheetCampuses: ['BNE'], growTeamCampuses: ['MNL'] } };
    expect(canViewRunsheetChannel(bne, GROW_TITLE, grow)).toBe(false);
    expect(canViewRunsheetChannel(bne, bneGrow, grow)).toBe(false);
  });

  it('keeps the team rules: Grow editor, growViewer occurrence and rostered kids key', () => {
    const growEditor = { ...mnl, rolesMap: { growEditor: ['19108'], viewer: ['20001'] }, access: access({}) };
    expect(canViewRunsheetChannel(growEditor, GROW_TITLE, grow)).toBe(true);
    const growViewer = { ...plain, rolesMap: { viewer: ['20001'], growViewer: ['477:2026-09-29'] } };
    expect(canViewRunsheetChannel(growViewer, GROW_TITLE, grow)).toBe(true);
    expect(canViewRunsheetChannel(growViewer, OTHER_GROW, grow)).toBe(false);
    const rostered = { ...plain, rolesMap: { viewer: ['20001'], rosteredViewer: ['kids:MNL:2026-09-27:09:00:00'] } };
    expect(canViewRunsheetChannel(rostered, KIDS, grow)).toBe(true);
    expect(canViewRunsheetChannel(rostered, 'MNL Kids Church // September 27, 2026 // 11AM', grow)).toBe(false);
  });

  it('fails closed for a session resolved before the team claims existed', () => {
    const legacy = { ...mnl, rolesMap: { editor: ['1'], viewer: ['1'] }, access: access({ runsheetEditCampuses: ['MNL'] }) };
    expect(canViewRunsheetChannel(legacy, KIDS, grow)).toBe(false);
    expect(canEditRunsheetChannel(legacy, KIDS, grow)).toBe(false);
    expect(canViewRunsheetChannel(legacy, SUNDAY, grow)).toBe(true);
    expect(canEditRunsheetChannel(legacy, SUNDAY, grow)).toBe(true);
  });

  it('does not widen edit: the Kids team views but never edits, and editors edit only where they view', () => {
    expect(canEditRunsheetChannel(kidsTeam, KIDS, grow)).toBe(false);
    expect(canEditRunsheetChannel(leader, KIDS, grow)).toBe(false);
    expect(canEditRunsheetChannel(staff, KIDS, grow)).toBe(true);
    expect(canEditRunsheetChannel(staff, GROW_TITLE, grow)).toBe(true);
    expect(canEditRunsheetTitle(staff, KIDS)).toBe(true);
    expect(canEditRunsheetTitle(staff, GROW_TITLE)).toBe(true);
    expect(canEditRunsheetTitle(kidsTeam, KIDS)).toBe(false);
    // An editor role with edit scope but no team claim is refused Kids and Grow edits.
    const editorNoClaim = { ...mnl, rolesMap: { editor: ['1'], viewer: ['1'] }, access: access({ runsheetEditCampuses: ['MNL'] }) };
    expect(canEditRunsheetTitle(editorNoClaim, KIDS)).toBe(false);
    expect(canEditRunsheetTitle(editorNoClaim, YOUTH)).toBe(true);
    // A Grow editor keeps Grow editing without any other claim.
    const growEditor = { ...mnl, rolesMap: { growEditor: ['19108'] }, access: access({}) };
    expect(canEditRunsheetChannel(growEditor, GROW_TITLE, grow)).toBe(true);
    expect(canEditRunsheetTitle(growEditor, GROW_TITLE)).toBe(true);
  });
});

describe('Global runsheet access', () => {
  const GLOBAL_TITLE = 'Global Prayer Night // December 20, 2026 // 6PM';
  const OTHER_GLOBAL_DATE = 'Global Prayer Night // December 27, 2026 // 6PM';
  const GLOBAL_GUID = globalRunsheetGuid(801, '2026-12-20');
  const OTHER_DATE_GUID = globalRunsheetGuid(801, '2026-12-27');
  const OTHER_SCHED_GUID = globalRunsheetGuid(802, '2026-12-20');
  const GLOBAL_SCHEDULES = [{ id: 801, name: 'Global Prayer Night' }];

  const mnlEditor = {
    rolesMap: { editor: ['7001'], viewer: ['7001'] },
    contact: { campusId: 1 },
    access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
  };
  const bneEditor = {
    rolesMap: { editor: ['7002'], viewer: ['7002'] },
    contact: { campusId: 2 },
    access: { runsheetCampuses: ['BNE'], runsheetEditCampuses: ['BNE'] },
  };
  const allEditor = {
    rolesMap: { editor: ['2'], viewer: ['2'] },
    access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] },
  };
  const group46ViewOnly = {
    rolesMap: { viewer: ['46'] },
    access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] },
  };
  const group46WithoutAll = {
    rolesMap: { viewer: ['46'] },
    access: { runsheetCampuses: [], runsheetEditCampuses: [] },
  };
  const allTierViewOnly = {
    rolesMap: { viewer: ['103375'] },
    access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] },
  };
  const mnlViewerOnly = {
    rolesMap: { viewer: ['20001'] },
    contact: { campusId: 1 },
    access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
  };
  const growOnlyEditor = {
    rolesMap: { growEditor: ['19108'] },
    contact: { campusId: 1 },
    access: { runsheetCampuses: [], runsheetEditCampuses: [] },
  };
  const globalRostered = {
    rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
    contact: { campusId: 1 },
    access: { runsheetCampuses: [], runsheetEditCampuses: [] },
  };
  const globalRosterFailed = {
    ...globalRostered,
    rosterLookupFailed: true,
  };

  it('allows anyone with runsheet edit on at least one campus (including ALL edit) to view and edit Global', () => {
    for (const s of [mnlEditor, bneEditor, allEditor]) {
      expect(canEditGlobalRunsheet(s)).toBe(true);
      expect(canViewRunsheetChannel(s, GLOBAL_TITLE, grow)).toBe(true);
      expect(canEditRunsheetChannel(s, GLOBAL_TITLE, grow)).toBe(true);
      expect(canEditRunsheetTitle(s, GLOBAL_TITLE)).toBe(true);
    }
  });

  it('allows Group 46 Global Staff and ALL-tier view-only holders to view Global, but never edit', () => {
    for (const s of [group46ViewOnly, group46WithoutAll, allTierViewOnly]) {
      expect(canViewRunsheetChannel(s, GLOBAL_TITLE, grow)).toBe(true);
      expect(canViewGlobalOccurrence(s, 801, '2026-12-20')).toBe(true);
      expect(canEditGlobalRunsheet(s)).toBe(false);
      expect(canEditRunsheetChannel(s, GLOBAL_TITLE, grow)).toBe(false);
      expect(canEditRunsheetTitle(s, GLOBAL_TITLE)).toBe(false);
    }
  });

  it('allows a Global-rostered volunteer to view only their exact schedule and Manila date, never edit', () => {
    expect(canViewRunsheetChannel(globalRostered, GLOBAL_TITLE, grow, { channelGuid: GLOBAL_GUID })).toBe(true);
    expect(canViewGlobalOccurrence(globalRostered, 801, '2026-12-20')).toBe(true);
    expect(canViewRunsheetChannel(globalRostered, GLOBAL_TITLE, grow, { globalSchedules: GLOBAL_SCHEDULES })).toBe(true);

    // Different date, different schedule, or missing context all deny.
    expect(canViewRunsheetChannel(globalRostered, OTHER_GLOBAL_DATE, grow, { channelGuid: OTHER_DATE_GUID })).toBe(false);
    expect(canViewRunsheetChannel(globalRostered, GLOBAL_TITLE, grow, { channelGuid: OTHER_SCHED_GUID })).toBe(false);
    expect(canViewGlobalOccurrence(globalRostered, 801, '2026-12-27')).toBe(false);
    expect(canViewGlobalOccurrence(globalRostered, 802, '2026-12-20')).toBe(false);
    expect(canViewRunsheetChannel(globalRostered, GLOBAL_TITLE, grow)).toBe(false);
    expect(canEditRunsheetChannel(globalRostered, GLOBAL_TITLE, grow)).toBe(false);
  });

  it('denies rostered-only Global access when roster lookup failed', () => {
    expect(canViewRunsheetChannel(globalRosterFailed, GLOBAL_TITLE, grow, { channelGuid: GLOBAL_GUID })).toBe(false);
    expect(canViewGlobalOccurrence(globalRosterFailed, 801, '2026-12-20')).toBe(false);
  });

  it('C1: a viewer of any campus’s services may view a Global runsheet, and never edit it', () => {
    for (const [campusId, code] of [[1, 'MNL'], [2, 'BNE'], [3, 'SEL']] as const) {
      const viewer = { ...mnlViewerOnly, contact: { campusId }, access: { runsheetCampuses: [code], runsheetEditCampuses: [] } };
      expect(canViewRunsheetChannel(viewer, GLOBAL_TITLE, grow)).toBe(true);
      expect(canViewGlobalOccurrence(viewer, 801, '2026-12-20')).toBe(true);
      expect(canEditGlobalRunsheet(viewer)).toBe(false);
      expect(canEditRunsheetChannel(viewer, GLOBAL_TITLE, grow)).toBe(false);
      expect(canEditRunsheetTitle(viewer, GLOBAL_TITLE)).toBe(false);
    }
  });

  it('C2: C1 does not give that viewer the blanket view behind the Global menu entry', () => {
    expect(hasBlanketGlobalView(mnlViewerOnly)).toBe(false);
  });

  it('limit: a rostered-only person gains nothing, whatever campus their scope names', () => {
    const rosteredOnly = {
      rolesMap: { rosteredViewer: ['MNL:2026-12-20:18:00:00'] },
      contact: { campusId: 1 },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
    };
    expect(canViewRunsheetChannel(rosteredOnly, GLOBAL_TITLE, grow, { channelGuid: GLOBAL_GUID })).toBe(false);
    expect(canViewGlobalOccurrence(rosteredOnly, 801, '2026-12-20')).toBe(false);
  });

  it('limit: a viewer role with no campus in view scope gains nothing', () => {
    const noScope = { ...mnlViewerOnly, access: { runsheetCampuses: [], runsheetEditCampuses: [] } };
    const otherCampusOnly = { ...mnlViewerOnly, access: { runsheetCampuses: ['BNE'], runsheetEditCampuses: [] } };
    for (const s of [noScope, otherCampusOnly]) {
      expect(canViewRunsheetChannel(s, GLOBAL_TITLE, grow, { channelGuid: GLOBAL_GUID })).toBe(false);
    }
  });

  it('denies Grow-only editors and unprivileged users on Global runsheets', () => {
    const growOnlyWithScope = { ...growOnlyEditor, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } };
    for (const s of [growOnlyEditor, growOnlyWithScope, { rolesMap: {}, access: { runsheetCampuses: ['MNL'] } }, null]) {
      expect(canViewRunsheetChannel(s, GLOBAL_TITLE, grow, { channelGuid: GLOBAL_GUID })).toBe(false);
      expect(canViewGlobalRunsheet(s, GLOBAL_TITLE, { scheduleId: 801, date: '2026-12-20' })).toBe(false);
      expect(canEditRunsheetChannel(s, GLOBAL_TITLE, grow)).toBe(false);
    }
  });

  const NIGHT = 'MNL // Grow class night // Runsheet Master Template';
  const night = { channelGuid: GROW_CLASS_NIGHT_TEMPLATE_GUIDS[0] };

  it.each([NIGHT, 'MNL // Course evening // Runsheet Master Template'])('lets a Grow-only editor see the Grow class night template as %s, and never edit it', (name) => {
    for (const schedules of [[], grow]) {
      expect(canViewRunsheetChannel(growOnlyEditor, name, schedules, night)).toBe(true);
      expect(canViewRunsheetChannel(growOnlyEditor, name, schedules, { channelGuid: night.channelGuid.toUpperCase() })).toBe(true);
      expect(canEditRunsheetChannel(growOnlyEditor, name, schedules)).toBe(false);
    }
  });

  it.each([
    NIGHT,
    'BNE // Grow class night // Runsheet Master Template',
    'MNL // Runsheet Master Template',
    'MNL // Sunday Template // Runsheet Master Template',
    'MNL // Grow graduation // Runsheet Master Template',
  ])('keeps another channel named %s closed to a Grow-only editor', (name) => {
    for (const context of [undefined, {}, { channelGuid: null }, { channelGuid: '' }, { channelGuid: GLOBAL_GUID }]) {
      expect(canViewRunsheetChannel(growOnlyEditor, name, grow, context)).toBe(false);
    }
    expect(canEditRunsheetChannel(growOnlyEditor, name, grow)).toBe(false);
  });

  it.each([
    'BNE // Grow class night // Runsheet Master Template',
    'MNL BNE // Grow class night // Runsheet Master Template',
    'MNL Grow class night // December 20, 2026 // 7PM',
    'MNL Crowne // December 20, 2026 // 6PM',
  ])('keeps that channel closed to them once it is named %s', (name) => {
    expect(canViewRunsheetChannel(growOnlyEditor, name, grow, night)).toBe(false);
  });

  it('gives the Grow class night template to nobody else new', () => {
    const noCampus = { rolesMap: { growEditor: ['19108'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } };
    const growVolunteer = { ...growOnlyEditor, rolesMap: { growViewer: ['1:2026-12-20'] } };
    for (const s of [mnlViewerOnly, growVolunteer, globalRostered, bneEditor, noCampus, null]) {
      expect(canViewRunsheetChannel(s, NIGHT, grow, night)).toBe(false);
    }
  });

  it('proves a Global grant never opens a campus runsheet', () => {
    const CAMPUS_TITLES = [
      'MNL Crowne // December 20, 2026 // 6PM',
      'BNE Chapel // December 20, 2026 // 6PM',
      'SEL Main // December 20, 2026 // 6PM',
      'MNL Kids Church // December 20, 2026 // 6PM',
      GROW_TITLE,
    ];
    for (const title of CAMPUS_TITLES) {
      expect(canViewRunsheetChannel(globalRostered, title, grow, { channelGuid: GLOBAL_GUID })).toBe(false);
      expect(canEditRunsheetChannel(globalRostered, title, grow)).toBe(false);
      expect(canViewRunsheetChannel(group46WithoutAll, title, grow)).toBe(false);
      expect(canEditRunsheetChannel(group46WithoutAll, title, grow)).toBe(false);
    }
    // BNE editor can edit Global, yet still cannot view or edit MNL runsheets.
    expect(canViewRunsheetChannel(bneEditor, 'MNL Crowne // December 20, 2026 // 6PM', grow)).toBe(false);
    expect(canEditRunsheetChannel(bneEditor, 'MNL Crowne // December 20, 2026 // 6PM', grow)).toBe(false);
  });
});
