import { describe, expect, it } from '@jest/globals';
import {
  canEditRunsheetChannel,
  canEditRunsheetTitle,
  canViewRunsheetChannel,
  runsheetEditCampuses,
  runsheetHomeCampus,
} from './runsheetChannelAccess';
import type { GrowSchedule } from './growRunsheets';
import { planOneOffSessions } from './oneOffRunsheet';

const grow: GrowSchedule[] = [{ id: 477, name: 'MNL Grow - Bible Essentials', iCalendarContent: '' }];
const GROW_TITLE = 'MNL Grow - Bible Essentials // September 29, 2026 // 7PM';
const OTHER_GROW = 'MNL Grow - Bible Essentials // October 6, 2026 // 7PM';
const SUNDAY = 'MNL Crowne // September 27, 2026 // 3PM';

describe('canViewRunsheetChannel', () => {
  it('keeps campus access for existing viewers', () => {
    const s = { rolesMap: { viewer: ['1'] }, access: { runsheetCampuses: ['MNL'] } };
    expect(canViewRunsheetChannel(s, SUNDAY, grow)).toBe(true);
    expect(canViewRunsheetChannel(s, GROW_TITLE, grow)).toBe(true);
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

describe('standalone one-off channel access', () => {
  const standalone = planOneOffSessions('Winter Workshop', 'MNL', '2026-09-27', ['15:00']).sessions![0].title;

  it('retains blanket home-campus view and edit rights without granting cross-campus access', () => {
    const viewer = { rolesMap: { viewer: ['1'] }, access: { runsheetCampuses: ['MNL'] } };
    const editor = {
      rolesMap: { editor: ['1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    };
    const otherCampus = {
      rolesMap: { viewer: ['1'], editor: ['1'] },
      access: { runsheetCampuses: ['BNE'], runsheetEditCampuses: ['BNE'] },
    };
    expect(canViewRunsheetChannel(viewer, standalone, grow)).toBe(true);
    expect(canEditRunsheetChannel(viewer, standalone, grow)).toBe(false);
    expect(canViewRunsheetChannel(editor, standalone, grow)).toBe(true);
    expect(canEditRunsheetChannel(editor, standalone, grow)).toBe(true);
    expect(canEditRunsheetTitle(editor, standalone)).toBe(true);
    expect(canViewRunsheetChannel(otherCampus, standalone, grow)).toBe(false);
    expect(canEditRunsheetChannel(otherCampus, standalone, grow)).toBe(false);
  });

  it('keeps roster gates for scheduled sessions and excludes standalone sessions from that eligibility', () => {
    const rostered = {
      rolesMap: { rosteredViewer: ['MNL:2026-09-27:15:00:00'] },
      contact: { campusId: 1 },
      access: { runsheetCampuses: [] },
    };
    expect(canViewRunsheetChannel(rostered, SUNDAY, grow)).toBe(true);
    expect(canViewRunsheetChannel(rostered, standalone, grow)).toBe(false);
  });

  it('keeps Grow course grants limited to scheduled Grow channels, including in the UI hint', () => {
    const growEditor = { rolesMap: { growEditor: ['1'] }, contact: { campusId: 1 } };
    const growViewer = { rolesMap: { growViewer: ['477:2026-09-29'] }, contact: { campusId: 1 } };
    const oneOffGrow = planOneOffSessions('Grow - Bible Essentials', 'MNL', '2026-09-29', ['19:00']).sessions![0].title;
    expect(canViewRunsheetChannel(growEditor, GROW_TITLE, grow)).toBe(true);
    expect(canViewRunsheetChannel(growViewer, GROW_TITLE, grow)).toBe(true);
    expect(canEditRunsheetChannel(growEditor, GROW_TITLE, grow)).toBe(true);
    expect(canEditRunsheetTitle(growEditor, GROW_TITLE)).toBe(true);
    expect(canViewRunsheetChannel(growEditor, oneOffGrow, grow)).toBe(false);
    expect(canViewRunsheetChannel(growViewer, oneOffGrow, grow)).toBe(false);
    expect(canEditRunsheetChannel(growEditor, oneOffGrow, grow)).toBe(false);
    expect(canEditRunsheetTitle(growEditor, oneOffGrow)).toBe(false);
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
