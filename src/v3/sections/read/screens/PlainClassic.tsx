'use client';

import React from 'react';
import { ClassicScreen } from '../ClassicScreen';
import { plainDetails } from '../plain';

export default function PlainClassic() {
  return <ClassicScreen details={plainDetails()} />;
}
