'use client';

import React from 'react';
import { sectionDetails } from '@/v3/sections/fixtures/rows';
import { ClassicScreen } from '../ClassicScreen';

/** Fast Songs run 3 minutes past their 9:15 AM end. What follows keeps its time. */
export default function OverClassic() {
  return <ClassicScreen details={sectionDetails('over')} />;
}
