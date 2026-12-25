'use client';

import React from 'react';
import { RunsheetCompareView } from '@/components/runsheet/RunsheetCompareView';
import { SECTION_FIELD_KEY, sectionToStored } from '@/lib/v3/plan/sections';
import { SECTION_ROW, sectionDetails } from '@/v3/sections/fixtures/rows';
import { ClassicFrame } from '../ClassicScreen';

/**
 * The 9AM services of two campuses. Both start at 8:00, so the only times that differ are the ones made
 * to: Slow Songs is 20 minutes in one and 25 in the other.
 */
function services() {
  const manila = { ...sectionDetails('sections'), channelId: 1, name: 'MNL Sunday Service // December 13, 2026 // 9AM' };
  const brisbane = { ...sectionDetails('sections'), channelId: 2, name: 'BNE Sunday Service // December 13, 2026 // 9AM' };
  const slowSongs = brisbane.items.find((item) => item.id === SECTION_ROW.slowSongs)!;
  slowSongs.attributeValues = { ...slowSongs.attributeValues, [SECTION_FIELD_KEY]: sectionToStored({ kind: 'length', minutes: 25 }) };
  return [manila, brisbane];
}

const loadSheets = async (channelIds: number[]) =>
  services()
    .filter((data) => channelIds.includes(data.channelId))
    .map((data) => ({ channelId: data.channelId, success: true, data }));

const CHANNEL_IDS = [1, 2];

/** Classic's compare view over made-up services. Read-only, so nothing on it saves. */
export default function SectionsCompare() {
  return (
    <ClassicFrame>
      <RunsheetCompareView channelIds={CHANNEL_IDS} onClose={() => {}} readOnly loadSheets={loadSheets} />
    </ClassicFrame>
  );
}
