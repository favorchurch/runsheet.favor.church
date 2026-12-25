/**
 * A made-up runsheet with no section headings (runsheet 255), for the fixtures and snapshot tests that
 * show Classic and the PDF are unchanged without them. All names are fictional. It imports nothing the
 * section work added, so the same file runs on the code from before it.
 */
import { FALLBACK_RUNSHEET_COLUMNS } from '@/constants/runsheetColumns';
import type { RunsheetDetails } from '@/types/Runsheet';
import { fixturePlan } from '@/v3/workspace/fixtures/data';

export const PLAIN_NAME = 'MNL Sunday Service // December 13, 2026 // 9AM';

/** title, minutes, platform, note. Zero-minute rows sit at the top and under a timed row. */
const PLAIN_ROWS: [string, number, string, string][] = [
  ['Doors open', 0, '', 'House lights up'],
  ['Pre-service countdown', 5, '', 'Countdown loop on the LED wall'],
  ['Fast Songs', 15, 'Sam Rivera', 'Full band'],
  ['Angels Medley', 0, '', 'Electric lead'],
  ['The Joy', 0, '', ''],
  ['MC1', 3 + 17 / 60, 'Jordan Cruz', 'Welcome first-time guests'],
  ['Slow Songs', 20, 'Sam Rivera', ''],
  ['Steadfast', 0, '', 'Keys lead'],
  ['Message', 40, 'Alex Santos', 'Series: Deep Water'],
  ['MC2', 3, 'Jordan Cruz', 'Announcements'],
];

export function plainDetails(): RunsheetDetails {
  return {
    channelId: 2291,
    name: PLAIN_NAME,
    subtitle: 'Main Auditorium',
    startTime: '8:00 AM',
    contentChannelTypeId: 13,
    columns: FALLBACK_RUNSHEET_COLUMNS,
    items: PLAIN_ROWS.map(([title, duration, platform, note], index) => ({
      id: 101 + index,
      title,
      order: index + 1,
      duration,
      songItemId: null,
      detail: note,
      attributeValues: { ACTIVITYTITLE: title, PLATFORM: platform, DESCRIPTION: note },
    })),
  };
}

export const plainPlan = () => fixturePlan({ canEdit: true, name: PLAIN_NAME });
