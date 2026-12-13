import { TITLE_FIELD_KEY, type PlanActivity, type SaveFieldResult, type ServicePlan } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import type { SongDetails } from '@/types/Song';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ServiceActionsApi, ServiceOption } from '../types';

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

function mc2Detail(): string {
  return sourcePlan().activities.find((a) => a.id === ACT.mc2)!.detail;
}

export const SERVICES: ServiceOption[] = [
  { channelId: SOURCE_ID, name: 'MNL Sunday Service // December 13, 2026 // 9AM', time: '9AM' },
  { channelId: 2292, name: 'MNL Sunday Service // December 13, 2026 // 11AM', time: '11AM' },
  { channelId: 2293, name: 'MNL Sunday Service // December 13, 2026 // 4PM', time: '4PM' },
  { channelId: 2290, name: 'MNL Sunday Service // December 6, 2026 // 9AM', time: '9AM' },
];

function entry(id: number, itemId: number, fieldKey: string, beforeValue: string, afterValue: string): V3ChangeLogEntry {
  return {
    id,
    channelId: SOURCE_ID,
    revision: id,
    entryIndex: 0,
    actorPersonId: 7,
    actorDisplayName: 'Paolo Reyes',
    changedAt: '2026-12-13T01:35:00.000Z',
    itemId,
    fieldKey,
    beforeValue,
    afterValue,
    summary: '',
  };
}

/** The recent changes of the 9:00 AM plan, oldest first. */
export const CHANGE_LOG: V3ChangeLogEntry[] = [
  entry(1, ACT.sermon, 'DURATION', '42', '45'),
  entry(2, ACT.mc2, 'DESCRIPTION', mc2Detail().replace(NEXT_STEPS, ''), mc2Detail()),
  entry(3, MC1_ID, 'PLATFORM', 'Migs Fernandez', 'Liza Ramos'),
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
  sheetMusicLinks: [
    { label: 'Chord chart (D)', url: 'https://files.example.org/steadfast-d.pdf' },
    { label: 'Vocal parts', url: 'https://files.example.org/steadfast-vocals.pdf' },
  ],
  sections: [
    { title: 'Verse 1', content: 'When the night is long and I cannot see' },
    { title: 'Chorus', content: 'You are steadfast, You remain', isChorus: true },
  ],
};

const SAVED: SaveFieldResult = { status: 'saved', itemId: 0, field: '', value: '', history: { recorded: false, reason: 'unconfigured' } };

/** In-memory stand-in for the server boundary: every call succeeds and nothing leaves the browser. */
export function fixtureServiceApi(): ServiceActionsApi {
  return {
    listServices: async () => ({ success: true, services: SERVICES }),
    loadPlan: async (channelId) => {
      const service = SERVICES.find((s) => s.channelId === channelId);
      if (!service) return { success: false, error: 'Not found', notFound: true };
      return { success: true, plan: channelId === SOURCE_ID ? sourcePlan() : laterPlan(channelId, service.name) };
    },
    saveField: async (input) => ({ ...SAVED, itemId: input.itemId, field: input.field, value: input.value }),
    getChangeLog: async () => ({ success: true, available: true, currentRevision: 3, entries: CHANGE_LOG }),
    exportPdf: async () => ({ success: true, filename: 'sunday-service.pdf', base64: '' }),
    duplicateService: async () => ({ success: true, channelId: 2300 }),
    deleteService: async () => ({ success: true }),
    loadSong: async () => ({ success: true, song: STEADFAST }),
  };
}
