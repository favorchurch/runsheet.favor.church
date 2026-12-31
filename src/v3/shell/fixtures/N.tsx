'use client';

import { AppShell } from '../AppShell';
import { useCountOnIcons } from '../countIcons';
import type { DestinationId } from '../destinations';
import { PageHeader } from '../PageHeader';
import '../shell.css';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

function RailPage({ current, title, collapsed = false, count = 1 }: { current: DestinationId; title: string; collapsed?: boolean; count?: number }) {
  return (
    <AppShell user={MARA} current={current} rosterCount={count} initialCollapsed={collapsed}>
      <PageHeader title={title} sub="Sunday 13 December · Manila" />
      <div className="v3-page">
        <p className="v3-muted">Fixture page body. The rail is the subject of this render.</p>
      </div>
    </AppShell>
  );
}

/** N01: the desktop rail at 1440, Home current. */
export function N01RailHome() {
  return <RailPage current="home" title="Home" />;
}

/** N02: the desktop rail at 1024, Roster current. */
export function N02RailRoster() {
  return <RailPage current="roster" title="Roster" />;
}

/** N03: the rail collapsed to 72 at 1440, icon only. */
export function N03RailCollapsed() {
  return <RailPage current="home" title="Home" collapsed />;
}

/** Issue 654: the Roster badge, and the same number on the browser tab's icon. At 390 the page shows the tab bar. */
function BadgePage({ count, collapsed }: { count: number; collapsed?: boolean }) {
  useCountOnIcons(count, null);
  return <RailPage current="home" title="Home" count={count} collapsed={collapsed} />;
}

export const BadgeNone = () => <BadgePage count={0} />;
export const BadgeFew = () => <BadgePage count={3} />;
export const BadgeMany = () => <BadgePage count={120} />;
export const BadgeNoneCollapsed = () => <BadgePage count={0} collapsed />;
export const BadgeFewCollapsed = () => <BadgePage count={3} collapsed />;
export const BadgeManyCollapsed = () => <BadgePage count={120} collapsed />;
