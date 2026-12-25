'use client';

import React from 'react';
import { sectionDetails } from '@/v3/sections/fixtures/rows';
import { ClassicScreen } from '../ClassicScreen';

export default function SectionsClassic() {
  return <ClassicScreen details={sectionDetails('sections')} />;
}
