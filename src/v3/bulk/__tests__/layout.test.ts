import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { gridTimeLine, locateLeft, moreColumnsStep, scrollState, tableColumns, teamEmphasis } from '../layout';

describe('tableColumns', () => {
  it('orders the 10 columns, marks Start and People view only, and ties team columns to their views', () => {
    const columns = tableColumns(fixturePlan({ canEdit: true }));
    expect(columns.map((c) => [c.label, c.width, c.team ?? '', c.edit ?? -1])).toEqual([
      ['Activity', 'act', '', 0],
      ['Start', 'start', '', -1],
      ['Min', 'min', '', 1],
      ['People', 'ppl', 'platform', -1],
      ['Detail', 'detail', '', 2],
      ['Main instrument', 'band', 'band', 3],
      ['LED / Live screens', 'screens', 'screens', 4],
      ['Overlay / Broadcast', 'broadcast', 'broadcast', 5],
      ['Lighting', 'lighting', 'lighting', 6],
      ['Audio', 'audio', 'audio', 7],
    ]);
  });

  it('gives a team column the grid does not know a default width and no team', () => {
    const plan = fixturePlan({ canEdit: true });
    const columns = tableColumns({ columns: [...plan.columns, { key: 'STAGE', name: 'Stage', kind: 'richText' }] });
    expect(columns[columns.length - 1]).toMatchObject({ label: 'Stage', width: 'team', team: undefined, edit: 8 });
  });
});

describe('teamEmphasis', () => {
  it('emphasises the chosen team, quiets other team columns and leaves the rest alone', () => {
    expect(teamEmphasis({ team: 'audio' }, 'audio')).toBe('hit');
    expect(teamEmphasis({ team: 'lighting' }, 'audio')).toBe('dim');
    expect(teamEmphasis({ team: 'platform' }, 'platform')).toBe('hit');
    expect(teamEmphasis({}, 'audio')).toBeNull();
    expect(teamEmphasis({ team: 'audio' }, 'all')).toBeNull();
  });
});

describe('scrollState', () => {
  it('reads scrolled, at the end and fitting, and sizes the position bar thumb', () => {
    expect(scrollState(0, 2000, 400)).toEqual({ scrolled: false, end: false, fits: false, thumbLeft: 0, thumbWidth: 20 });
    expect(scrollState(3, 2000, 400)).toMatchObject({ scrolled: true, end: false });
    expect(scrollState(1599, 2000, 400)).toMatchObject({ scrolled: true, end: true, thumbLeft: 79.95 });
    expect(scrollState(0, 1000, 1000)).toMatchObject({ fits: true, end: true, thumbWidth: 100 });
  });
});

describe('moreColumnsStep and locateLeft', () => {
  it('scrolls about one screen of columns, at least 160', () => {
    expect(moreColumnsStep(390, 144)).toBe(197);
    expect(moreColumnsStep(320, 116)).toBe(163);
    expect(moreColumnsStep(200, 144)).toBe(160);
  });
  it('puts a column right next to the sticky Activity column, never before the start', () => {
    expect(locateLeft(1200, 144)).toBe(1056);
    expect(locateLeft(100, 144)).toBe(0);
  });
});

describe('gridTimeLine', () => {
  it('says the campus time and that rows above were planned for earlier', () => {
    expect(gridTimeLine(9 * 60 + 47.6, 'Manila')).toBe('9:47 AM Manila time. Rows above were planned for earlier.');
  });
  it('says only the campus time before the first row', () => {
    expect(gridTimeLine(8 * 60 + 5, 'Manila', false)).toBe('8:05 AM Manila time.');
  });
});
