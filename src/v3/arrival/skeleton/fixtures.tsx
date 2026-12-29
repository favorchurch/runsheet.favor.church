'use client';

import '@/v3/shell/shell.css';
import '@/v3/home/home-day.css';
import '@/v3/workspace/workspace.css';
import './skeleton.css';
import { ArrivalShell } from './ArrivalShell';

// The Next.js development badge sits over the rail's account place and would hide "Signing in". Fixtures only.
const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

function Arrival({ path, collapsed }: { path: string; collapsed?: boolean }) {
  return (
    <>
      <style>{HIDE_DEV_BADGE}</style>
      <ArrivalShell path={path} initialCollapsed={collapsed} />
    </>
  );
}

export const ArrivalHome = () => <Arrival path="/" />;
export const ArrivalHomeCollapsed = () => <Arrival path="/" collapsed />;
export const ArrivalServices = () => <Arrival path="/services" />;
export const ArrivalRunsheet = () => <Arrival path="/runsheet" />;
