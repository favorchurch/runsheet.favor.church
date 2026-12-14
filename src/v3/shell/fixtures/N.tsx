'use client';

import { AppShell } from '../AppShell';
import type { DestinationId } from '../destinations';
import { PageHeader } from '../PageHeader';
import '../shell.css';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

function RailPage({ current, title, collapsed = false }: { current: DestinationId; title: string; collapsed?: boolean }) {
  return (
    <AppShell user={MARA} current={current} rosterCount={1} initialCollapsed={collapsed}>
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
