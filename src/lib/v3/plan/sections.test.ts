import { getSegmentProgress } from '@/lib/runsheetLiveProgress';
import {
  isStoredSection,
  parseSection,
  sectionRows,
  sectionState,
  sectionToStored,
  walkRows,
  type SectionTiming,
  type TimingRow,
} from './sections';
import { computePlannedTimes, computeRipple, normalizeDuration } from './timeline';

const act = (durationMinutes: number): TimingRow => ({ durationMinutes });
const head = (section: SectionTiming, durationMinutes = 0): TimingRow => ({ durationMinutes, section });
const END = (minutes: number): SectionTiming => ({ kind: 'end', minutes });
const LENGTH = (minutes: number): SectionTiming => ({ kind: 'length', minutes });
const NONE: SectionTiming = { kind: 'none' };
const spans = (rows: readonly TimingRow[], start = 0) =>
  walkRows(rows, start).rows.map((t) => [t.plannedStartMinutes, t.plannedEndMinutes]);

/** A repeatable random stream (mulberry32). */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whole minutes, 3:17-style seconds, zero and junk. */
function randomDuration(next: () => number): number {
  const pick = next();
  if (pick < 0.1) return 0;
  if (pick < 0.15) return NaN;
  if (pick < 0.2) return -5;
  if (pick < 0.5) return Math.floor(next() * 1800) / 60;
  return Math.floor(next() * 30) + 1;
}

describe('parseSection and sectionToStored', () => {
  it('reads the three stored forms and writes them back', () => {
    for (const [raw, timing] of [
      ['none', NONE],
      ['end:75', END(75)],
      ['length:20', LENGTH(20)],
      ['end:3.283333', END(3.283333)],
    ] as const) {
      expect(parseSection(raw)).toEqual(timing);
      expect(sectionToStored(timing)).toBe(raw);
      expect(isStoredSection(raw)).toBe(true);
    }
  });

  it('reads an empty or missing value as an ordinary activity', () => {
    for (const raw of ['', '   ', null, undefined]) expect(parseSection(raw)).toBeUndefined();
    expect(sectionToStored(undefined)).toBe('');
  });

  it('reads any other value as a section with no set time', () => {
    for (const raw of ['yes', 'end:', 'end:-5', 'end:9:15', 'until:75', 'end:1441', 'length:abc', 'END:75']) {
      expect(parseSection(raw)).toEqual(NONE);
      expect(isStoredSection(raw)).toBe(false);
    }
  });
});

describe('walkRows', () => {
  it('gives a heading no time, whatever duration it holds', () => {
    expect(spans([act(5), head(NONE, 40), act(10)])).toEqual([[0, 5], [5, 5], [5, 15]]);
    expect(walkRows([act(5), head(NONE, 40)], 0).plannedEndMinutes).toBe(5);
  });

  it('starts what follows at the set end when the songs run short', () => {
    const rows = [head(END(15)), act(5), act(7), act(4)];
    rows.splice(3, 0, head(NONE));
    expect(spans(rows)).toEqual([[0, 0], [0, 5], [5, 12], [15, 15], [15, 19]]);
    expect(sectionState(rows, 0)).toMatchObject({ overMinutes: 0, freeMinutes: 3, setEndMinutes: 15 });
  });

  it('starts what follows at the set end when the songs run long, overlapping them', () => {
    const rows = [head(END(15)), act(8), act(10), head(NONE), act(4)];
    expect(spans(rows)).toEqual([[0, 0], [0, 8], [8, 18], [15, 15], [15, 19]]);
    expect(sectionState(rows, 0)).toMatchObject({ overMinutes: 3, freeMinutes: 0 });
  });

  it('keeps later starts when earlier edits push the section past its set end', () => {
    const rows = [act(80), head(END(75)), act(5), act(5), head(NONE), act(4)];
    expect(spans(rows)).toEqual([[0, 80], [80, 80], [80, 85], [85, 90], [75, 75], [75, 79]]);
    // The 5 min late start counts, as does the songs' own 10 min.
    expect(sectionState(rows, 1)).toMatchObject({ startMinutes: 80, overMinutes: 15, freeMinutes: 0 });
    for (const [start, end] of spans(rows)) expect(end).toBeGreaterThanOrEqual(start);
  });

  it('counts a late start as over for a section with nothing under it', () => {
    expect(sectionState([act(80), head(END(75))], 1)).toMatchObject({ overMinutes: 5, freeMinutes: 0 });
  });

  it('ends a section with a length that long after its own start', () => {
    const rows = [act(10), head(LENGTH(20)), act(25), head(NONE), act(1)];
    expect(spans(rows)).toEqual([[0, 10], [10, 10], [10, 35], [30, 30], [30, 31]]);
    expect(sectionState(rows, 1)).toMatchObject({ setEndMinutes: 30, overMinutes: 5 });
    expect(sectionState([head(LENGTH(20)), act(12)], 0)).toMatchObject({ freeMinutes: 8, overMinutes: 0 });
  });

  it('measures "ends at" from the runsheet start', () => {
    expect(spans([head(END(75)), act(5), head(NONE)], 480)).toEqual([[480, 480], [480, 485], [555, 555]]);
  });

  it('lets a section with no set time run its activities one after another', () => {
    expect(spans([head(NONE), act(5), act(6)])).toEqual([[0, 0], [0, 5], [5, 11]]);
    expect(sectionState([head(NONE), act(5)], 0)).toMatchObject({ setEndMinutes: null, overMinutes: 0, freeMinutes: 0 });
  });

  it('takes the planned end from the last set end, not the last row', () => {
    expect(walkRows([head(END(30)), act(5)], 100).plannedEndMinutes).toBe(130);
    expect(walkRows([head(END(30)), act(45)], 100).plannedEndMinutes).toBe(130);
    expect(walkRows([head(END(30)), act(5), head(NONE), act(2)], 100).plannedEndMinutes).toBe(132);
    expect(walkRows([], 100).plannedEndMinutes).toBe(100);
  });

  it('never calls float noise over or free', () => {
    const third = 197 / 60;
    const rows = [head(LENGTH(third * 3)), act(third), act(third), act(third)];
    expect(sectionState(rows, 0)).toMatchObject({ overMinutes: 0, freeMinutes: 0 });
  });

  it('gives the rows of a section and nothing for a row that is not a heading', () => {
    const rows = [act(1), head(NONE), act(2), act(3), head(NONE), act(4)];
    expect(sectionRows(rows, 1)).toEqual([act(2), act(3)]);
    expect(sectionRows(rows, 4)).toEqual([act(4)]);
    expect(sectionRows(rows, 0)).toEqual([]);
    expect(sectionState(rows, 0)).toBeNull();
    expect(sectionState(rows, 99)).toBeNull();
  });
});

describe('live window', () => {
  it('moves the mark to the next activity at its planned start when songs run over', () => {
    const { rows } = walkRows([head(END(15)), act(8), act(10), head(NONE), act(4)], 0);
    expect(rows[2]).toEqual({ plannedStartMinutes: 8, plannedEndMinutes: 18, liveEndMinutes: 15 });
    const live = (clock: number) =>
      rows.flatMap((t, i) => (getSegmentProgress('d', t.plannedStartMinutes, t.liveEndMinutes, { dateKey: 'd', minutes: clock }) === 'current' ? [i] : []));
    expect(live(14.9)).toEqual([2]);
    expect(live(15)).toEqual([4]);
  });

  it('has at most one live row, never a heading, and elapsed rows as a block at the top', () => {
    const next = random(255);
    const timing = (): SectionTiming => {
      const pick = next();
      if (pick < 0.3) return NONE;
      return pick < 0.65 ? END(Math.floor(next() * 90)) : LENGTH(Math.floor(next() * 30));
    };
    for (let run = 0; run < 600; run++) {
      const rows = Array.from({ length: Math.floor(next() * 14) }, () =>
        next() < 0.3 ? head(timing(), randomDuration(next)) : act(randomDuration(next)),
      );
      const walk = walkRows(rows, 480);
      const clocks = [
        ...walk.rows.flatMap((t) => [t.plannedStartMinutes, t.liveEndMinutes]),
        walk.plannedEndMinutes,
        ...Array.from({ length: 10 }, () => 470 + next() * 200),
      ];
      for (const minutes of clocks) {
        const states = walk.rows.map((t) =>
          getSegmentProgress('d', t.plannedStartMinutes, t.liveEndMinutes, { dateKey: 'd', minutes }),
        );
        const live = states.flatMap((state, i) => (state === 'current' ? [i] : []));
        expect(live.length).toBeLessThanOrEqual(1);
        for (const i of live) expect(rows[i].section).toBeUndefined();
        const elapsed = states.filter((state) => state === 'past').length;
        expect(states.slice(0, elapsed).every((state) => state === 'past')).toBe(true);
        // Nothing is live above an elapsed row either.
        if (live.length) expect(live[0]).toBeGreaterThanOrEqual(elapsed);
      }
      for (const t of walk.rows) {
        expect(t.plannedEndMinutes).toBeGreaterThanOrEqual(t.plannedStartMinutes);
        expect(t.liveEndMinutes).toBeLessThanOrEqual(walk.plannedEndMinutes);
      }
    }
  });
});

describe('rows with no SECTION value', () => {
  /** The arithmetic before sections, kept here as the reference. */
  function previous(rows: readonly { durationMinutes: number }[], serviceStartMinutes: number) {
    let clock = serviceStartMinutes;
    const times = rows.map((row) => {
      const start = clock;
      clock += normalizeDuration(row.durationMinutes);
      return { plannedStartMinutes: start, plannedEndMinutes: clock };
    });
    return { times, end: clock };
  }

  it('walks exactly as before', () => {
    const next = random(94);
    for (let run = 0; run < 1000; run++) {
      const start = next() < 0.5 ? 480 : Math.floor(next() * 86400) / 60;
      const rows = Array.from({ length: Math.floor(next() * 30) }, (_, id) => ({ id, durationMinutes: randomDuration(next) }));
      const old = previous(rows, start);
      const walk = walkRows(rows, start);
      expect(walk.plannedEndMinutes).toBe(old.end);
      expect(walk.rows).toStrictEqual(old.times.map((t) => ({ ...t, liveEndMinutes: t.plannedEndMinutes })));
      expect(computePlannedTimes(rows, start)).toStrictEqual(old.times.map((t, id) => ({ id, ...t })));
    }
  });
});

describe('computeRipple with sections', () => {
  const rows = [
    { id: 1, durationMinutes: 0, section: END(15) },
    { id: 2, durationMinutes: 5 },
    { id: 3, durationMinutes: 10 },
    { id: 4, durationMinutes: 0, section: NONE },
    { id: 5, durationMinutes: 4 },
  ];
  const plan = { serviceStartMinutes: 0, activities: rows };

  it('moves only the rows inside a section with a set time', () => {
    expect(computeRipple(plan, 2, 8)).toMatchObject({ movedCount: 1, deltaMinutes: 3, newPlannedEndMinutes: 19 });
    expect(computeRipple(plan, 3, 20)).toMatchObject({ movedCount: 0, newPlannedEndMinutes: 19 });
  });

  it('never gives a heading time', () => {
    expect(computeRipple(plan, 1, 30)).toMatchObject({ movedCount: 0, deltaMinutes: 0, newEndMinutes: 0, newPlannedEndMinutes: 19 });
  });
});
