'use client';

import {
  ArrowDownTrayIcon,
  ArrowTopRightOnSquareIcon,
  ArrowsRightLeftIcon,
  DocumentDuplicateIcon,
  ShareIcon,
  TrashIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { APP_URL } from '@/constants/client';
import { NARROW_MAX_WIDTH } from '@/v3/live-edit/useViewport';
import { Button, Toast, type MenuItem } from '@/v3/ui';
import type { TeamViewId } from '@/v3/workspace/model';
import { useOnline } from '@/v3/workspace/useOnline';
import { serviceHref } from './CompareTable';
import { CompareView } from './CompareView';
import { useCompareSet, type CompareSet } from './useCompareSet';
import { CopyRowsSheet } from './CopyRowsSheet';
import { DeleteServiceSheet } from './DeleteServiceSheet';
import { DuplicateSheet } from './DuplicateSheet';
import { ExportSheet } from './ExportSheet';
import { serviceLabel } from './services';
import { ShareSheet } from './ShareSheet';
import { serviceShareUrl } from './shareLink';
import { SongSheet } from './SongSheet';
import type { ServiceActionsApi } from './types';

export type ActionSheet = 'share' | 'export' | 'duplicate' | 'compare' | 'copy' | 'delete';

export interface SongRef {
  id: number | string;
  title: string;
  key?: string;
  bpm?: string | number;
}

/** What the host hands the workspace: its header menu entries, its Share button and the song opener. */
export interface ServiceActionParts {
  moreItems: MenuItem[];
  headerTools: ReactNode;
  openSong: (song: SongRef) => void;
  /** Opens the full-screen compare (any day or campus). */
  openCompare: () => void;
  /** The workspace's own compare: the same-day toggles in its second bar (issue 303, Rico's compare R4). */
  compare: CompareSet;
}

export interface ServiceActionsHostProps {
  plan: ServicePlan;
  api: ServiceActionsApi;
  /** The workspace renders with these parts; the sheets are rendered after it, outside its header. */
  children: (parts: ServiceActionParts) => ReactNode;
  /** Start time label, e.g. "9:00 AM", for sheet copy. */
  time?: string;
  /** Time of the last confirmed save, e.g. "9:46 AM". */
  savedAt?: string;
  /** The team view the workspace is showing: Export PDF starts on it. */
  view?: TeamViewId;
  /** Entries other features own (Version history), placed after Export PDF. */
  extraItems?: MenuItem[];
  /** Forces the connection state (fixtures). Defaults to the browser's. */
  offline?: boolean;
  now?: Date;
  /** Origin of the share link. Defaults to the app URL. */
  origin?: string;
  /** Moves to another page (router.push). Defaults to a full page load. */
  navigate?: (href: string) => void;
  /**
   * T21: a planner reading a running service (SPEC 13.4, R4). The menu keeps Share, Export PDF,
   * Version history, Duplicate and Compare, then says "Turn on Edit for more actions."
   */
  readFirst?: boolean;
  /** T21: the Runsheet tab under 900 ends the menu with Account (SPEC 13.1, R6). */
  onAccount?: () => void;
  /** Open a sheet on first render (fixtures and deep links). */
  initialSheet?: ActionSheet;
  initialSong?: SongRef;
}

const TOAST_MS = 6000;
/** The wide layout breakpoint (SPEC section 4). */
const WIDE_MIN_WIDTH = 1180;
const WIDE_QUERY = `(min-width: ${WIDE_MIN_WIDTH}px)`;
const NARROW_QUERY = `(max-width: ${NARROW_MAX_WIDTH}px)`;
export const TURN_ON_EDIT = 'Turn on Edit for more actions.';
const NEEDS_CONNECTION = 'Needs a connection';

/** Whether a media query matches. False on the server and first paint. */
function useMedia(media: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(media);
    const sync = () => setMatches(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, [media]);
  return matches;
}

const icon = (Icon: typeof ShareIcon) => <Icon aria-hidden="true" className="v3-ic" />;

function needsConnection(label: string, offline: boolean): ReactNode {
  return offline ? (
    <>
      {label} <span className="v3-act-small v3-muted">{NEEDS_CONNECTION}</span>
    </>
  ) : (
    label
  );
}

/**
 * Service actions: Share (link and QR), Export PDF, Duplicate, Compare, Copy changes, Delete and the
 * song sheet. Controls a person cannot use are not rendered: viewers get Share and Export PDF only.
 * Share is a header button at 1180 and up and a More menu entry below. Everything except Share needs
 * a connection and says so when offline.
 */
export function ServiceActionsHost(props: ServiceActionsHostProps) {
  const { plan, api, children } = props;
  const online = useOnline();
  const offline = props.offline ?? !online;
  // Share sits in the header at 1180 and up and leaves the menu.
  const wide = useMedia(WIDE_QUERY);
  const narrow = useMedia(NARROW_QUERY);
  const now = useMemo(() => props.now ?? new Date(), [props.now]);
  const navigate = props.navigate ?? ((href: string) => window.location.assign(href));
  const [sheet, setSheet] = useState<ActionSheet | null>(props.initialSheet ?? null);
  const [song, setSong] = useState<SongRef | null>(props.initialSong ?? null);
  const [toast, setToast] = useState<string | null>(null);
  const compare = useCompareSet({ plan, api, now, offline });

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const canEdit = plan.canEdit;
  const readFirst = canEdit && Boolean(props.readFirst);
  const open = (next: ActionSheet) => () => setSheet(next);
  const close = () => setSheet(null);
  /** A sheet that finishes after it was closed, or after another sheet opened, must not close that one. */
  const done = (finished: ActionSheet) => (message: string) => {
    setSheet((current) => (current === finished ? null : current));
    setToast(message);
  };

  const items: MenuItem[] = [];
  if (!wide) items.push({ id: 'share', label: 'Share', icon: icon(ShareIcon), onSelect: open('share') });
  items.push({
    id: 'pdf',
    label: needsConnection('Export PDF', offline),
    icon: icon(ArrowDownTrayIcon),
    disabled: offline,
    onSelect: open('export'),
  });
  items.push(...(props.extraItems ?? []));
  // Issue 300: compare is read only, so everyone who can read this runsheet gets it, not only editors.
  const compareItem: MenuItem = { id: 'compare', label: needsConnection('Compare with another service', offline), icon: icon(ArrowsRightLeftIcon), disabled: offline, onSelect: open('compare') };
  if (canEdit) {
    items.push(
      { id: 'duplicate', label: needsConnection('Duplicate', offline), icon: icon(DocumentDuplicateIcon), disabled: offline, separatorBefore: true, onSelect: open('duplicate') },
      compareItem,
    );
  } else {
    items.push({ ...compareItem, separatorBefore: true });
  }
  if (readFirst) {
    // A caption, not an action: it stays reachable with the arrow keys so it is read.
    items.push({ id: 'turn-on-edit', label: <span className="v3-ws-menu-cap">{TURN_ON_EDIT}</span>, disabled: true });
  } else if (canEdit) {
    items.push(
      { id: 'propagate', label: needsConnection('Copy rows to another service', offline), icon: icon(ArrowTopRightOnSquareIcon), disabled: offline, onSelect: open('copy') },
      { id: 'delete', label: needsConnection('Delete service', offline), icon: icon(TrashIcon), danger: true, disabled: offline, separatorBefore: true, onSelect: open('delete') },
    );
  }

  if (props.onAccount && narrow) {
    items.push({ id: 'account', label: 'Account', icon: icon(UserIcon), separatorBefore: true, onSelect: props.onAccount });
  }

  const headerTools = (
    <Button className="v3-act-share" icon={icon(ShareIcon)} onClick={open('share')}>
      Share
    </Button>
  );

  const label = serviceLabel({ name: plan.name, time: '' }, now);

  return (
    <>
      {children({ moreItems: items, headerTools, openSong: (ref) => setSong(ref), openCompare: open('compare'), compare })}

      {sheet === 'share' ? <ShareSheet url={serviceShareUrl(plan.channelId, props.origin ?? APP_URL)} onClose={close} /> : null}
      {sheet === 'export' ? (
        <ExportSheet channelId={plan.channelId} initialView={props.view ?? 'all'} savedAt={props.savedAt} api={api} onClose={close} onDone={done('export')} />
      ) : null}
      {canEdit && sheet === 'duplicate' ? (
        <DuplicateSheet
          channelId={plan.channelId}
          sourceName={plan.name}
          activityCount={plan.activities.length}
          api={api}
          onClose={close}
          onDuplicated={(id) => {
            close();
            navigate(`/services/${id}`);
          }}
          onOpenCreated={(id) => {
            close();
            navigate(`/services/${id}`);
          }}
        />
      ) : null}
      {sheet === 'compare' ? (
        <CompareView plan={plan} api={api} now={now} view={props.view} offline={offline} onClose={close} onOpen={(id, activityId) => navigate(serviceHref(id, activityId))} />
      ) : null}
      {canEdit && !readFirst && sheet === 'copy' ? <CopyRowsSheet plan={plan} api={api} now={now} thisTime={props.time} onClose={close} onDone={done('copy')} /> : null}
      {canEdit && !readFirst && sheet === 'delete' ? (
        <DeleteServiceSheet
          channelId={plan.channelId}
          label={label || plan.name}
          activityCount={plan.activities.length}
          api={api}
          onClose={close}
          onDeleted={() => {
            close();
            navigate('/services');
          }}
        />
      ) : null}
      {song ? <SongSheet songId={song.id} title={song.title} songKey={song.key} bpm={song.bpm} api={api} onClose={() => setSong(null)} /> : null}
      {toast ? <Toast>{toast}</Toast> : null}
    </>
  );
}
