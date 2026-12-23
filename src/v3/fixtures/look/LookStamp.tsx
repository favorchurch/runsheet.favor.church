'use client';

import { useLayoutEffect } from 'react';
import { lookStamp, type Look } from '@/v3/type-controls/look';
import { applyLook, savedLook } from '@/v3/type-controls/useLook';

/**
 * Puts this look on <html> and holds it for the render, saving nothing. The inline script does it as the
 * document parses, so the first paint is already in this look and not in whatever the device saved while a
 * lazy fixture loads; the layout effect covers a client navigation, where no script runs. When the render
 * goes, the look saved on the device comes back.
 */
export function LookStamp({ look }: { look: Look }) {
  useLayoutEffect(() => {
    applyLook(look);
    return () => applyLook(savedLook());
  }, [look]);
  return <script dangerouslySetInnerHTML={{ __html: lookStamp(look) }} />;
}
