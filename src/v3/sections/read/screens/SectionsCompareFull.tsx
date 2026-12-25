'use client';

import React from 'react';
import SectionsCompare from './SectionsCompare';

/**
 * Compare fills the window and scrolls its list inside it, so a picture stops partway down. Here the frame
 * grows with the list instead. Only this screen has these rules. They say !important because Tailwind's
 * classes do here (tailwind.config.js).
 */
const FULL_LENGTH = `
  [data-testid='classic-fixture'] .fixed.inset-0 { position: static !important; }
  [data-testid='classic-fixture'] .fixed.inset-0 > div { height: auto !important; overflow: visible !important; }
  [data-testid='classic-fixture'] .flex-1.overflow-auto { flex: none !important; overflow: visible !important; }
`;

export default function SectionsCompareFull() {
  return (
    <>
      <style>{FULL_LENGTH}</style>
      <SectionsCompare />
    </>
  );
}
