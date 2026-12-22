'use client';

import { useLayoutEffect, type ComponentType, type ReactNode } from 'react';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import { HomeDayLive } from '@/v3/home/homeDayFixtures';
import { ServicesList } from '@/v3/services/fixtures/ServicesFixtures';
import { TypeControlsStartOpen } from '@/v3/type-controls/TypeControls';
import type { Look } from '@/v3/type-controls/look';
import { applyLook } from '@/v3/type-controls/useLook';

/** Puts this look on <html> for the render, without saving it, and gives back what was there when the render goes. */
function InLook({ look, children }: { look: Look; children: ReactNode }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const before = root.getAttribute('data-look');
    applyLook(look, root);
    return () => {
      if (before === null) root.removeAttribute('data-look');
      else root.setAttribute('data-look', before);
    };
  }, [look]);
  return <>{children}</>;
}

/** The Sunday timeline, editing on, as in the stamped Classic captures. */
function Timeline({ aa }: { aa: boolean }) {
  return (
    <TypeControlsStartOpen.Provider value={aa}>
      <R6Screen service="sun9b" role="planner" editing />
    </TypeControlsStartOpen.Provider>
  );
}

const inLook =
  (look: Look, Screen: ComponentType): ComponentType =>
  function LookScreen() {
    return (
      <InLook look={look}>
        <Screen />
      </InLook>
    );
  };

/** Issue 302 (Green / Classic look, Gold Stamp R2): the stamped captures' screens, each in the look it names. */
export const GreenAaSheet = inLook('green', () => <Timeline aa />);
export const ClassicAaSheetWithTheLookRowTimeline = inLook('classic', () => <Timeline aa />);
export const ClassicHome = inLook('classic', HomeDayLive);
export const ClassicServicesList = inLook('classic', ServicesList);
export const ClassicTimeline = inLook('classic', () => <Timeline aa={false} />);
