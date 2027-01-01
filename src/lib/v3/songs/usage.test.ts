import { describe, expect, it } from '@jest/globals';
import { globalRunsheetGuid } from '@/lib/v3/global/identity';
import { editorOf, globalEditor, growEditor, kidsTeamOf, rosteredVolunteer, viewerOf } from '@/lib/v3/services/testSessions';
import { historyOf, linkedSources, summarise, usesFor, type UsageSources, type UsageViewer } from './usage';

const SONG = 10;
const TITLE = 20;

interface Row {
  channel: number;
  song: number;
  title?: string;
  order?: number;
  /** The row's title column, when it differs from the title field. */
  mirror?: string;
}

function sources(channels: Record<number, string>, rows: Row[]): UsageSources {
  return {
    songFieldId: SONG,
    titleFieldId: TITLE,
    channels: Object.entries(channels).map(([Id, Name]) => ({ Id: Number(Id), Name })),
    rows: rows.map((row, i) => ({ Id: 100 + i, ContentChannelId: row.channel, Order: row.order ?? i, Title: row.mirror ?? '' })),
    values: rows.flatMap((row, i) => [
      { AttributeId: SONG, EntityId: 100 + i, Value: String(row.song) },
      ...(row.title === undefined ? [] : [{ AttributeId: TITLE, EntityId: 100 + i, Value: row.title }]),
    ]),
  };
}

/** Sunday 13 December 2026, 10:00 in Manila. */
const NOW = new Date('2026-12-13T02:00:00Z');
const viewer = (session: unknown, now = NOW): UsageViewer => ({ session: session as never, growSchedules: [], now });

const PAST = 'MNL Crowne // December 6, 2026 // 9AM';
const TODAY = 'MNL Crowne // December 13, 2026 // 4PM';
const LATER = 'MNL Crowne // December 20, 2026 // 9AM';

const usesOf = (src: UsageSources, session: unknown = globalEditor, song = 1) => usesFor(src, viewer(session)).get(song) ?? [];

describe('usesFor: what a service gives', () => {
  it.each([['Joy', 'Bb-B', 'Bb-B'], ['Joy (E)', 'Bb-B', 'Bb-B'], ['Joy (E)', '', 'E']])('uses stored keys before title keys', (title, stored, expected) => {
    const src = sources({ 1: PAST }, [{ channel: 1, song: 1, title }]);
    src.songKeysFieldId = 30;
    src.values = [...src.values, { AttributeId: 30, EntityId: 100, Value: stored }];
    expect(usesOf(src)[0].key).toBe(expected);
  });
  it('reads date, campus, time, name and key as the runsheet shows them', () => {
    expect(usesOf(sources({ 1: PAST }, [{ channel: 1, song: 1, title: '<p>Joy (<strong>Bb-B</strong>)</p>' }]))).toEqual([
      { serviceId: 1, date: '2026-12-06', campus: 'MNL', time: '9AM', name: 'MNL Crowne', key: 'Bb-B', past: true },
    ]);
  });

  it('falls back to the title column only when the title field is empty', () => {
    const src = sources({ 1: PAST, 2: LATER }, [
      { channel: 1, song: 1, mirror: 'Joy - Key D' },
      { channel: 2, song: 1, title: 'Joy', mirror: 'Joy (A)' },
    ]);
    expect(usesOf(src).map((use) => use.key)).toEqual(['D', undefined]);
  });

  it('counts today and earlier as past, later as coming', () => {
    const src = sources({ 1: PAST, 2: TODAY, 3: LATER }, [1, 2, 3].map((channel) => ({ channel, song: 1 })));
    expect(usesOf(src).map((use) => [use.serviceId, use.past])).toEqual([[1, true], [2, true], [3, false]]);
  });

  it('judges today on the clock of the service campus', () => {
    // 22:30 on 12 December in Manila is 00:30 on 13 December in Brisbane.
    const src = sources(
      { 1: 'MNL Crowne // December 13, 2026 // 9AM', 2: 'BNE Sunday // December 13, 2026 // 9AM' },
      [{ channel: 1, song: 1 }, { channel: 2, song: 1 }],
    );
    const uses = usesFor(src, viewer(globalEditor, new Date('2026-12-12T14:30:00Z'))).get(1)!;
    expect(uses.map((use) => [use.campus, use.past])).toEqual([['MNL', false], ['BNE', true]]);
  });

  it('counts a song that is in a service twice once, with its keys in row order', () => {
    const src = sources({ 1: PAST }, [
      { channel: 1, song: 1, title: 'Joy (C)', order: 3 },
      { channel: 1, song: 1, title: 'Joy (Bb-B)', order: 1 },
      { channel: 1, song: 1, title: 'Joy (B)', order: 2 },
      { channel: 1, song: 1, title: 'Joy', order: 4 },
    ]);
    expect(usesOf(src).map((use) => use.key)).toEqual(['Bb-B-C']);
  });

  it('keeps a key that comes back after another', () => {
    const src = sources({ 1: PAST }, ['G', 'A', 'G'].map((key) => ({ channel: 1, song: 1, title: `Joy (${key})` })));
    expect(usesOf(src).map((use) => use.key)).toEqual(['G-A-G']);
  });

  it('leaves out templates, undated runsheets, rows with no song and channels it was not given', () => {
    const src = sources(
      {
        1: 'MNL // December 6, 2026 // Runsheet Master Template',
        2: 'MNL // Youth December 6, 2026 // Runsheet Master Template',
        3: 'MNL Crowne planning notes',
        4: PAST,
      },
      [
        { channel: 1, song: 1 },
        { channel: 2, song: 1 },
        { channel: 3, song: 1 },
        { channel: 4, song: 0 },
        { channel: 99, song: 1 },
      ],
    );
    expect(usesFor(src, viewer(globalEditor)).size).toBe(0);
  });
});

describe('usesFor: who may see it', () => {
  const channels = {
    1: PAST,
    2: 'BNE Sunday // December 6, 2026 // 9AM',
    3: 'MNL Kids Church // December 6, 2026 // 9AM',
    4: 'MNL Grow - Basics // December 5, 2026 // 2PM',
  };
  const src = sources(channels, [1, 2, 3, 4].map((channel) => ({ channel, song: 1, title: 'Joy (G)' })));
  const ids = (session: unknown) => usesOf(src, session).map((use) => use.serviceId).sort();

  it('gives a Manila reader no count, date or row from a Brisbane service', () => {
    expect(ids(viewerOf('MNL'))).toEqual([1]);
    const onlyBrisbane = sources({ 2: channels[2] }, [{ channel: 2, song: 1 }]);
    const uses = usesFor(onlyBrisbane, viewer(viewerOf('MNL')));
    expect(summarise(uses)).toEqual({});
    expect(historyOf(uses.get(1) ?? [], 'G')).toEqual({ keys: [], unrecorded: 0, coming: [], past: [] });
  });

  it('keeps Kids and Grow services with their teams', () => {
    expect(ids(kidsTeamOf('MNL'))).toEqual([1, 3]);
    expect(ids(editorOf('MNL'))).toEqual([1, 3, 4]);
    expect(ids(growEditor)).toEqual([]);
  });

  it('shows a rostered volunteer the Global service their roster names, by its Guid', () => {
    const channel = { Id: 1, Name: 'Global // Night of Worship // December 6, 2026 // 7PM' };
    const src = sources({}, [{ channel: 1, song: 1 }]);
    const serving = rosteredVolunteer(['global:123:2026-12-06']);
    const found = (Guid: string) => usesOf({ ...src, channels: [{ ...channel, Guid }] }, serving).length;
    expect(found(globalRunsheetGuid(123, '2026-12-06'))).toBe(1);
    expect(found(globalRunsheetGuid(124, '2026-12-06'))).toBe(0);
  });

  it('shows a Global service to a campus reader on their own clock, with no campus', () => {
    const global = sources({ 1: 'Global // Night of Worship // December 6, 2026 // 7PM' }, [{ channel: 1, song: 1 }]);
    const inBrisbane = { ...viewerOf('BNE'), contact: { campusId: 2 } };
    expect(usesOf(global, inBrisbane)).toMatchObject([{ campus: null, date: '2026-12-06', time: '9PM', past: true }]);
  });
});

describe('summary and history', () => {
  const src = sources(
    {
      1: 'MNL Crowne // November 29, 2026 // 9AM',
      2: PAST,
      3: 'MNL Crowne // December 6, 2026 // 4PM',
      4: 'BNE Sunday // November 22, 2026 // 9AM',
      5: LATER,
      6: 'MNL Crowne // December 27, 2026 // 9AM',
    },
    [
      { channel: 1, song: 1, title: 'Joy (G)' },
      { channel: 2, song: 1, title: 'Joy' },
      { channel: 3, song: 1, title: 'Joy - Key A' },
      { channel: 4, song: 1, title: 'Joy (G)' },
      { channel: 5, song: 1, title: 'Joy' },
      { channel: 6, song: 1, title: 'Joy (E)' },
    ],
  );
  const uses = usesFor(src, viewer(globalEditor));

  it('summarises past and coming with the last date and campus', () => {
    expect(summarise(uses)).toEqual({ 1: { sung: 4, coming: 2, last: { date: '2026-12-06', campus: 'MNL' } } });
  });

  it('has no last date for a song that is only coming', () => {
    const coming = usesFor(sources({ 1: LATER }, [{ channel: 1, song: 1 }]), viewer(globalEditor));
    expect(summarise(coming)).toEqual({ 1: { sung: 0, coming: 1 } });
  });

  it('lists past newest first and coming soonest first, and marks the original key', () => {
    const history = historyOf(uses.get(1)!, 'g');
    expect(history.past.map((service) => service.serviceId)).toEqual([3, 2, 1, 4]);
    expect(history.coming.map((service) => service.serviceId)).toEqual([5, 6]);
    expect(history.last).toMatchObject({ serviceId: 3, time: '4PM', key: 'A' });
    expect(history.last).not.toHaveProperty('past');
    // Coming keys are not yet played, and a coming service with none is not "older".
    expect(history.keys).toEqual([
      { key: 'G', count: 2, original: true },
      { key: 'A', count: 1, original: false },
    ]);
    expect(history.unrecorded).toBe(1);
  });

  it('matches the original key however the flat is typed', () => {
    expect(historyOf(usesOf(sources({ 1: PAST }, [{ channel: 1, song: 1, title: 'Joy (Bb)' }])), 'B♭').keys).toEqual([
      { key: 'Bb', count: 1, original: true },
    ]);
  });

  it('marks no key original when the song has none', () => {
    expect(historyOf(uses.get(1)!, undefined).keys.some((key) => key.original)).toBe(false);
  });
});

describe('linkedSources', () => {
  const whole = sources({ 1: PAST, 2: LATER, 3: TODAY }, [
    { channel: 1, song: 1, title: 'Joy (A)' },
    { channel: 1, song: 2, mirror: 'Rest - Key D' },
    { channel: 2, song: 1, title: 'Joy' },
    { channel: 3, song: 0, title: 'Welcome' },
  ]);
  whole.songKeysFieldId = 30;
  whole.values = [...whole.values, { AttributeId: 30, EntityId: 102, Value: 'E' }, { AttributeId: TITLE, EntityId: 999, Value: 'A row that is gone' }];
  whole.rows = [...whole.rows, { Id: 500, ContentChannelId: 1, Order: 9, Title: 'No song' }];

  it('keeps only the rows that link a song, their values and their runsheets', () => {
    const kept = linkedSources(whole);
    expect(kept.rows.map((row) => row.Id)).toEqual([100, 101, 102]);
    expect(new Set(kept.values.map((value) => value.EntityId))).toEqual(new Set([100, 101, 102]));
    expect(kept.channels.map((channel) => channel.Id)).toEqual([1, 2]);
  });

  it('counts the same from them as from everything', () => {
    for (const session of [globalEditor, editorOf('MNL'), viewerOf('MNL')]) {
      expect(usesFor(linkedSources(whole), viewer(session))).toEqual(usesFor(whole, viewer(session)));
    }
    expect(usesFor(whole, viewer(globalEditor)).size).toBe(2);
  });
});
