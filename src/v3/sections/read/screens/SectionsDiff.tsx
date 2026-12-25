'use client';

import React from 'react';
import { RunsheetTableEditor, type DiffReaders } from '@/components/runsheet/RunsheetTableEditorDiff';
import { sectionDetails } from '@/v3/sections/fixtures/rows';
import { ClassicScreen } from '../ClassicScreen';
import { useDrive } from '../useDrive';
import { setSlowSongsTo25 } from './SectionsCompare';

/** The same morning twice: the Youth room's Slow Songs run 25 minutes, not 20. */
const MAIN = sectionDetails('sections');
const YOUTH = { ...sectionDetails('sections'), channelId: MAIN.channelId + 1, name: 'MNL Youth Service // December 13, 2026 // 9AM' };
setSlowSongsTo25(YOUTH);

const READERS: DiffReaders = {
  channels: async () => ({
    success: true,
    channels: [
      { id: MAIN.channelId, name: MAIN.name, time: '9AM' },
      { id: YOUTH.channelId, name: YOUTH.name, time: '9AM Youth' },
    ],
  }),
  sheets: async () => [{ channelId: YOUTH.channelId, success: true, data: YOUTH }],
};

function DiffEditor(props: React.ComponentProps<typeof RunsheetTableEditor>) {
  return <RunsheetTableEditor {...props} readers={READERS} />;
}

/** Picks the second service in the Diff control, which is all that opens the diff. */
function openDiff(): boolean {
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Diff against service"]');
  if (select) {
    select.value = String(YOUTH.channelId);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  const choose = document.querySelector<HTMLButtonElement>('button[aria-label="Choose service to diff"]');
  if (choose && !choose.disabled) choose.click();
  return false;
}

/** Classic's service diff over two made-up services, already open. */
export default function SectionsDiff() {
  useDrive(openDiff);
  return <ClassicScreen details={MAIN} editor={DiffEditor} />;
}
