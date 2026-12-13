'use client';

import {
  ArrowLeftIcon,
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  DocumentTextIcon,
  EllipsisHorizontalIcon,
  EyeIcon,
  HomeIcon,
  LinkIcon,
  ListBulletIcon,
  LockClosedIcon,
  ShareIcon,
  TableCellsIcon,
  QueueListIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityRow,
  Avatar,
  Button,
  Dot,
  IconButton,
  Menu,
  RunsheetIcon,
  SegmentedSwitch,
  SidebarIcon,
  SkipLink,
} from '@/v3/ui';
import { SERVICE_FIXTURE as svc } from './serviceFixture';

const NAV = [
  { id: 'home', label: 'Home', Icon: HomeIcon },
  { id: 'roster', label: 'Roster', Icon: CalendarIcon },
  { id: 'services', label: 'Services', Icon: QueueListIcon },
  { id: 'runsheet', label: 'Runsheet', Icon: DocumentTextIcon },
] as const;

const VIEWS = ['All', 'Platform', 'Band', 'Screens', 'Broadcast', 'Lighting', 'Audio'];

/**
 * D16 "Keyboard focus": the desktop service workspace (1440 wide) with the keyboard focus ring on
 * the second activity. Fixture data only; nothing here talks to Rock or server actions.
 */
export function D16KeyboardFocusRing() {
  const [mode, setMode] = useState<'timeline' | 'bulk'>('timeline');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [view, setView] = useState('All');
  const focusRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    focusRef.current?.focus({ preventScroll: true });
  }, []);

  const filled = svc.roles.filter((role) => 'person' in role && role.person).length;

  return (
    <>
      <SkipLink />
      <div className="v3-shell">
        <aside className="v3-rail v3-chrome" aria-label="Runsheet">
          <div className="v3-brand-row">
            <span className="v3-brand">
              <RunsheetIcon onDark decorative />
              <span className="v3-brand-word">Runsheet</span>
            </span>
            <button type="button" className="v3-rail-tog" aria-label="Collapse sidebar" title="Collapse sidebar">
              <SidebarIcon className="v3-ic" />
            </button>
          </div>
          <nav className="v3-nav" aria-label="Main">
            {NAV.map(({ id, label, Icon }) => (
              <a key={id} href={`#${id}`} className="v3-tab" aria-current={id === 'services' ? 'page' : undefined}>
                <Icon aria-hidden="true" className="v3-ic-l" />
                <span>{label}</span>
                {id === 'roster' ? (
                  <span className="v3-count" aria-label={`${svc.rosterCount} needs a response`}>
                    {svc.rosterCount}
                  </span>
                ) : null}
              </a>
            ))}
          </nav>
          <button type="button" className="v3-me">
            <Avatar initials={svc.viewer.initials} name={svc.viewer.name} />
            <span>
              <span className="v3-me-n">{svc.viewer.name}</span>
              <span className="v3-me-c">{svc.viewer.campus}</span>
            </span>
          </button>
        </aside>

        <main id="main" className="v3-main">
          <header className="v3-svc-top">
            <div className="v3-svc-bar">
              <IconButton label="Back to Services" icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />} />
              <div className="v3-svc-ttl">
                <h1>{svc.title}</h1>
                <p className="v3-svc-sub">{svc.sub}</p>
              </div>
              <div className="v3-svc-tools">
                <span className="v3-sync" role="status">
                  <CheckIcon aria-hidden="true" className="v3-ic-s" />
                  Saved · {svc.savedAt}
                </span>
                <span className="v3-presence" aria-label="Also editing">
                  {svc.presence.map((person) => (
                    <Avatar key={person.initials} small initials={person.initials} name={person.name} />
                  ))}
                </span>
                <SegmentedSwitch
                  label="Layout"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'timeline', label: 'Timeline', icon: <ListBulletIcon aria-hidden="true" className="v3-ic" /> },
                    { value: 'bulk', label: 'Bulk edit', icon: <TableCellsIcon aria-hidden="true" className="v3-ic" /> },
                  ]}
                />
                <Button icon={<ShareIcon aria-hidden="true" className="v3-ic" />}>Share</Button>
                <Menu
                  label="More actions"
                  trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />}
                  items={[
                    { id: 'history', label: 'Version history' },
                    { id: 'duplicate', label: 'Duplicate' },
                    { id: 'compare', label: 'Compare' },
                    { id: 'copy', label: 'Copy changes to other services' },
                    { id: 'pdf', label: 'Export PDF' },
                    { id: 'delete', label: 'Delete service', danger: true, separatorBefore: true },
                  ]}
                />
              </div>
            </div>
          </header>

          <div className="v3-svc-body">
            <section className="v3-tl" aria-label="Timeline">
              <div className="v3-chg-bar">
                <Dot />
                <span>
                  <b>{svc.changes.count} changes</b> since you last opened. Latest {svc.changes.latest}.
                </span>
                <button type="button" className="v3-btn v3-btn-quiet">
                  Mark as seen
                </button>
              </div>
              <ul>
                {svc.activities.map((act, index) => (
                  <ActivityRow
                    key={act.id}
                    ref={index === 1 ? focusRef : undefined}
                    start={act.start}
                    duration={act.duration}
                    title={act.title}
                    people={'people' in act ? act.people : undefined}
                    sub={'sub' in act ? act.sub : undefined}
                    change={'change' in act ? act.change : undefined}
                    expanded={Boolean(open[act.id])}
                    onToggle={() => setOpen((prev) => ({ ...prev, [act.id]: !prev[act.id] }))}
                  >
                    {'sub' in act ? <p>{act.sub}</p> : <p className="v3-muted">No detail yet.</p>}
                  </ActivityRow>
                ))}
              </ul>
            </section>

            <aside className="v3-svc-side" aria-label="Service context">
              <section className="v3-ctx">
                <h2>
                  Key roles <span className="v3-n">{filled} of {svc.roles.length} filled</span>
                </h2>
                <p className="v3-small v3-muted v3-inline">
                  <LinkIcon aria-hidden="true" className="v3-ic-s" /> From Rock roster
                </p>
                <ul className="v3-roles">
                  {svc.roles.map((role) => (
                    <li key={role.role}>
                      <span className="v3-r">{role.role}</span>
                      <span>
                        <button
                          type="button"
                          className={'person' in role && role.person ? 'v3-role-v' : 'v3-role-v v3-unfilled'}
                          aria-label={`${role.role}: ${'person' in role && role.person ? role.person : 'Unfilled'}. Change`}
                        >
                          {'person' in role && role.person ? role.person : 'Unfilled'}
                          <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="v3-ctx">
                <h2>
                  <LockClosedIcon aria-hidden="true" className="v3-ic" /> Preacher notes{' '}
                  <span className="v3-n">Restricted</span>
                </h2>
                <p className="v3-small v3-muted">
                  Only the preacher, service director and producers of this service can see this section.
                </p>
              </section>
            </aside>
          </div>

          <div className="v3-fab">
            <Menu
              label={`View: ${view}`}
              placement="up"
              selectable
              triggerClassName="v3-fab-btn"
              trigger={
                <>
                  <EyeIcon aria-hidden="true" className="v3-ic" />
                  <span>
                    View: <b>{view}</b>
                  </span>
                  <ChevronUpIcon aria-hidden="true" className="v3-ic-s" />
                </>
              }
              items={VIEWS.map((name) => ({
                id: name,
                label: name,
                selected: name === view,
                onSelect: () => setView(name),
              }))}
            />
          </div>
        </main>
      </div>
    </>
  );
}
