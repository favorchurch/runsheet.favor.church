import { TITLE_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import type { SongDetails } from '@/types/Song';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ServiceActionsApi, ServiceOption } from '../types';
import { planCopyRows, selectedCopyUpdates } from '../copyRows';

/** Fixture data for the service action renders (M37, M38, M41, D11). All names are fictional. */

/** The fixed clock of the stamped design: Sunday 13 December 2026, 9:47 AM. */
export const FIXTURE_NOW = new Date(2026, 11, 13, 9, 47);

export const SOURCE_ID = 2291;
const NEXT_STEPS = '<li><strong>Next steps:</strong> Grow Class starts 10 January</li>';
const MC1_ID = 7;

/** Fills `fields` the way the real plan does, so fixtures exercise the same paths. */
function withFields(plan: ServicePlan): ServicePlan {
  return {
    ...plan,
    activities: plan.activities.map((a) => ({
      ...a,
      fields: {
        [TITLE_FIELD_KEY]: a.title,
        DURATION: String(a.durationMinutes),
        SONGITEMID: '',
        PLATFORM: a.people[0]?.names.join(', ') ?? '',
        DESCRIPTION: a.detail,
        ...Object.fromEntries(a.teamNotes.map((n) => [n.key, n.value])),
      },
    })),
  };
}

function edited(plan: ServicePlan, id: number, change: (a: PlanActivity) => PlanActivity): ServicePlan {
  return withFields({ ...plan, activities: plan.activities.map((a) => (a.id === id ? change(a) : a)) });
}

/** This service: the 9:00 AM Sunday plan. */
export function sourcePlan(canEdit = true): ServicePlan {
  return withFields({ ...fixturePlan({ canEdit, channelId: SOURCE_ID }), name: 'MNL Sunday Service // December 13, 2026 // 9AM' });
}

/** The 11:00 AM plan: Sermon is 42 min, MC2 lacks the Next steps line, MC1 is Migs Fernandez. */
export function laterPlan(channelId: number, name: string): ServicePlan {
  let plan = { ...sourcePlan(), channelId, name };
  plan = edited(plan, ACT.sermon, (a) => ({ ...a, durationMinutes: 42, fields: { ...a.fields, DURATION: '42' } }));
  plan = edited(plan, ACT.mc2, (a) => {
    const detail = a.detail.replace(NEXT_STEPS, '');
    return { ...a, detail, fields: { ...a.fields, DESCRIPTION: detail } };
  });
  return edited(plan, MC1_ID, (a) => ({
    ...a,
    people: a.people.map((cell) => ({ ...cell, names: ['Migs Fernandez'] })),
    fields: { ...a.fields, PLATFORM: 'Migs Fernandez' },
  }));
}

export const SERVICES: ServiceOption[] = [
  { channelId: SOURCE_ID, name: 'MNL Sunday Service // December 13, 2026 // 9AM', time: '9AM' },
  { channelId: 2292, name: 'MNL Sunday Service // December 13, 2026 // 11AM', time: '11AM' },
  { channelId: 2293, name: 'MNL Sunday Service // December 13, 2026 // 4PM', time: '4PM' },
  { channelId: 2290, name: 'MNL Sunday Service // December 6, 2026 // 9AM', time: '9AM' },
];

export const STEADFAST: SongDetails = {
  id: 4,
  title: 'Steadfast',
  cleanTitle: 'Steadfast',
  artist: 'Favor Worship',
  key: 'D',
  bpm: '68',
  timeSignature: '6/8',
  ccli: '7177412',
  rockUrl: 'https://rock.example.org/song/4',
  youtubeUrl: 'https://www.youtube.com/watch?v=steadfast-ref',
  sheetMusicLinks: [
    { label: 'Chord chart (D)', url: 'https://files.example.org/steadfast-d.pdf' },
    { label: 'Vocal parts', url: 'https://files.example.org/steadfast-vocals.pdf' },
  ],
  sections: [
    { title: 'Verse 1', content: 'When the night is long and I cannot see' },
    { title: 'Chorus', content: 'You are steadfast, You remain', isChorus: true },
  ],
};

/** Made-up song ids for the Copy rows song render: the source's, then another one 11 AM already holds. */
const SOURCE_SONGS: Partial<Record<number, number>> = { [ACT.fastSongs]: 7, [ACT.slowSongs]: 4 };
const ELEVEN_SONGS: Partial<Record<number, number>> = { [ACT.slowSongs]: 12 };

const COPY_SONG_TITLES: Record<number, string> = { 4: 'Steadfast', 7: 'Way Maker', 12: 'Goodness of God' };

function withSongs(plan: ServicePlan, songs: Partial<Record<number, number>>): ServicePlan {
  return {
    ...plan,
    activities: plan.activities.map((a) => {
      const song = songs[a.id];
      return song ? { ...a, songItemId: song, fields: { ...a.fields, SONGITEMID: String(song) } } : a;
    }),
  };
}

export function copySongSourcePlan(canEdit = true): ServicePlan {
  return withSongs(sourcePlan(canEdit), SOURCE_SONGS);
}

/** Copy rows with songs: 11 AM has the song field and no Fast Songs yet, 4 PM has no song field. */
export function copySongApi(): ServiceActionsApi {
  return {
    ...fixtureServiceApi(),
    loadSong: async ({ songId }) => {
      const title = COPY_SONG_TITLES[Number(songId)];
      return { success: true, song: { ...STEADFAST, id: Number(songId), title, cleanTitle: title } };
    },
    previewCopyRows: async ({ targetId, itemIds, includePeople }) => {
      const target = SERVICES.find((service) => service.channelId === targetId);
      if (!target) return { success: false, error: 'Not found' };
      const later = laterPlan(targetId, target.name);
      const plan = { ...later, activities: later.activities.filter((row) => row.id !== ACT.fastSongs) };
      const hasSongField = targetId === 2292;
      const rows = planCopyRows(copySongSourcePlan(), hasSongField ? withSongs(plan, ELEVEN_SONGS) : plan, itemIds, includePeople, hasSongField);
      return { success: true, preview: { fingerprint: 'fixture', rows } };
    },
  };
}

/** In-memory stand-in for the server boundary: every call succeeds and nothing leaves the browser. */
export function fixtureServiceApi(): ServiceActionsApi {
  return {
    listServices: async () => ({ success: true, services: SERVICES }),
    loadPlan: async (channelId) => {
      const service = SERVICES.find((s) => s.channelId === channelId);
      if (!service) return { success: false, error: 'Not found', notFound: true };
      return { success: true, plan: channelId === SOURCE_ID ? sourcePlan() : laterPlan(channelId, service.name) };
    },
    previewCopyRows: async ({ targetId, itemIds, includePeople }) => {
      const target = SERVICES.find((service) => service.channelId === targetId);
      if (!target) return { success: false, error: 'Not found' };
      // Pre-created 11 AM service: rows are deliberately reordered and All-In Huddle is absent.
      const plan = laterPlan(targetId, target.name);
      const activities = targetId === 2292 ? [...plan.activities].reverse().filter((row) => row.id !== 2) : plan.activities;
      return { success: true, preview: { fingerprint: 'fixture', rows: planCopyRows(sourcePlan(), { ...plan, activities }, itemIds, includePeople) } };
    },
    applyCopyRows: async (input) => {
      const result = await fixtureServiceApi().previewCopyRows(input);
      if (!result.success) return { added: 0, updated: 0, failures: [], error: result.error };
      const replace = new Set(input.replaceFields);
      return {
        added: result.preview.rows.filter((row) => row.kind === 'add').length,
        updated: result.preview.rows.filter((row) => selectedCopyUpdates(row, replace).length > 0).length,
        failures: [],
      };
    },
    exportPdf: async () => ({ success: true, filename: 'sunday-service.pdf', base64: '' }),
    duplicateService: async () => ({ success: true, channelId: 2300 }),
    deleteService: async () => ({ success: true }),
    loadSong: async ({ title }) => ({ success: true, song: title ? { ...STEADFAST, title, cleanTitle: title } : STEADFAST }),
  };
}
