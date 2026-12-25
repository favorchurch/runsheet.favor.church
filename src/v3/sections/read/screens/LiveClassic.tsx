'use client';

import React, { useLayoutEffect, useState } from 'react';
import { sectionDetails } from '@/v3/sections/fixtures/rows';
import { ClassicScreen } from '../ClassicScreen';

/** 9:02 AM in Manila on the runsheet's own day: inside Fast Songs, during Angels Medley. */
const NOW = '2026-12-13T09:02:00+08:00';

/**
 * The Classic editor marks the live row by `new Date()`, so while this screen is open `new Date()` with no
 * argument is NOW. Set in a layout effect, which runs before the editor first reads the clock.
 */
export default function LiveClassic() {
  const [fixed, setFixed] = useState(false);
  useLayoutEffect(() => {
    const real = globalThis.Date;
    globalThis.Date = new Proxy(real, {
      construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [NOW], newTarget),
    });
    setFixed(true);
    return () => {
      globalThis.Date = real;
    };
  }, []);
  return fixed ? <ClassicScreen details={sectionDetails('sections')} /> : null;
}
