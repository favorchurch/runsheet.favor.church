'use client';

import { useEffect, type ComponentType } from 'react';
import { HomeDayLive, HomeDayTypical } from '@/v3/home/homeDayFixtures';
import type { LiveAnswer } from '@/v3/shell/useLiveNavigation';
import { Welcome } from '@/v3/welcome/Welcome';
import { PlainTimeline, Roster as RosterScreen, Services as ServicesScreen } from './LookFixtures';
import '@/v3/welcome/welcome.css';

/** An existing fixture screen with the welcome over it: only the path and the live answer are supplied. */
function over(Screen: ComponentType, path: string, live: LiveAnswer): ComponentType {
  return function WelcomeFixture() {
    // Runs after the welcome's own effects: the browser tests wait for it before asserting that nothing opened.
    useEffect(() => {
      document.documentElement.setAttribute('data-welcome-ready', '');
    }, []);
    return (
      <>
        <Screen />
        <Welcome path={path} live={live} />
      </>
    );
  };
}

export const Home = over(HomeDayTypical, '/', 'quiet');
export const Services = over(ServicesScreen, '/services', 'quiet');
export const Roster = over(RosterScreen, '/roster', 'quiet');
export const HomeLive = over(HomeDayLive, '/', 'running');
export const HomeUnknown = over(HomeDayTypical, '/', 'unknown');
export const Runsheet = over(PlainTimeline, '/runsheet', 'quiet');
