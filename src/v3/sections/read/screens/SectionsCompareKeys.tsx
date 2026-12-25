'use client';

import React from 'react';
import { RunsheetCompareView } from '@/components/runsheet/RunsheetCompareView';
import { FALLBACK_RUNSHEET_COLUMNS } from '@/constants/runsheetColumns';
import { SECTION_FIELD_KEY, sectionToStored } from '@/lib/v3/plan/sections';
import type { RunsheetDetails } from '@/types/Runsheet';
import { ClassicFrame } from '../ClassicScreen';

/** A heading "Songs" and an activity titled "section::Songs", which compare keeps as two rows. */
function service(channelId: number, campus: string): RunsheetDetails {
  const heading = sectionToStored({ kind: 'length', minutes: 20 });
  return {
    channelId,
    name: `${campus} Sunday Service // December 13, 2026 // 9AM`,
    startTime: '8:00 AM',
    contentChannelTypeId: 13,
    sectionsEnabled: true,
    columns: FALLBACK_RUNSHEET_COLUMNS.filter((column) => column.key === 'DESCRIPTION'),
    items: [
      {
        id: channelId * 10 + 1,
        title: 'Songs',
        order: 1,
        duration: 0,
        attributeValues: { ACTIVITYTITLE: 'Songs', [SECTION_FIELD_KEY]: heading, DESCRIPTION: 'Note on the heading' },
      },
      {
        id: channelId * 10 + 2,
        title: 'section::Songs',
        order: 2,
        duration: 5,
        attributeValues: { ACTIVITYTITLE: 'section::Songs', DESCRIPTION: 'Note on the activity' },
      },
    ],
  };
}

const loadSheets = async (channelIds: number[]) =>
  [service(1, 'MNL'), service(2, 'BNE')]
    .filter((data) => channelIds.includes(data.channelId))
    .map((data) => ({ channelId: data.channelId, success: true, data }));

const CHANNEL_IDS = [1, 2];

/** Read-only, so nothing on it saves. */
export default function SectionsCompareKeys() {
  return (
    <ClassicFrame>
      <RunsheetCompareView channelIds={CHANNEL_IDS} onClose={() => {}} readOnly loadSheets={loadSheets} />
    </ClassicFrame>
  );
}
