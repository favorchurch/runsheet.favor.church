'use client';

import React from 'react';
import SectionsCompare from './SectionsCompare';

/**
 * Compare fills the window and scrolls its list inside it, so a picture stops partway down. Here the frame
 * grows with the list instead. Only this screen has these rules.
 */
const FULL_LENGTH = `
  [data-testid='classic-fixture'] .fixed.inset-0 { position: static; }
  [data-testid='classic-fixture'] .fixed.inset-0 > div { height: auto; overflow: visible; }
  [data-testid='classic-fixture'] .flex-1.overflow-auto { flex: none; overflow: visible; }
`;

export default function SectionsCompareFull() {
  return (
    <>
      <style>{FULL_LENGTH}</style>
      <SectionsCompare />
    </>
  );
}
