'use client';

import {
  ArrowDownTrayIcon,
  ArrowTopRightOnSquareIcon,
  ArrowsRightLeftIcon,
  DocumentDuplicateIcon,
  ShareIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { APP_URL } from '@/constants/client';
import { Button, Toast, type MenuItem } from '@/v3/ui';
import type { TeamViewId } from '@/v3/workspace/model';
import { useOnline } from '@/v3/workspace/useOnline';
import { CompareSheet } from './CompareSheet';
import { CopyChangesSheet } from './CopyChangesSheet';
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
  /** Where the classic Grow sync lives. Editors get a link to it in the More menu. */
  growSyncHref?: string;
  /** Moves to another page (router.push). Defaults to a full page load. */
  navigate?: (href: string) => void;
  /** Open a sheet on first render (fixtures and deep links). */
  initialSheet?: ActionSheet;
  initialSong?: SongRef;
}

const TOAST_MS = 6000;
const WIDE_QUERY = '(min-width: 1180px)';
const NEEDS_CONNECTION = 'Needs a connection';

/** True at 1180 and up, where Share sits in the header and leaves the menu. False on the server and first paint. */
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(WIDE_QUERY);
    const sync = () => setWide(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return wide;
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
  const wide = useWide();
  const now = useMemo(() => props.now ?? new Date(), [props.now]);
  const navigate = props.navigate ?? ((href: string) => window.location.assign(href));
  const [sheet, setSheet] = useState<ActionSheet | null>(props.initialSheet ?? null);
  const [song, setSong] = useState<SongRef | null>(props.initialSong ?? null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const canEdit = plan.canEdit;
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
  if (canEdit) {
    items.push(
      { id: 'duplicate', label: needsConnection('Duplicate', offline), icon: icon(DocumentDuplicateIcon), disabled: offline, separatorBefore: true, onSelect: open('duplicate') },
      { id: 'compare', label: needsConnection('Compare with another service', offline), icon: icon(ArrowsRightLeftIcon), disabled: offline, onSelect: open('compare') },
      { id: 'propagate', label: needsConnection('Copy changes to other services', offline), icon: icon(ArrowTopRightOnSquareIcon), disabled: offline, onSelect: open('copy') },
      {
        id: 'grow-sync',
        label: 'Grow sync in classic Runsheet',
        icon: icon(ArrowTopRightOnSquareIcon),
        onSelect: () => navigate(props.growSyncHref ?? '/create'),
      },
      { id: 'delete', label: needsConnection('Delete service', offline), icon: icon(TrashIcon), danger: true, disabled: offline, separatorBefore: true, onSelect: open('delete') },
    );
  }

  const headerTools = (
    <Button className="v3-act-share" icon={icon(ShareIcon)} onClick={open('share')}>
      Share
    </Button>
  );

  const label = serviceLabel({ name: plan.name, time: '' }, now);

  return (
    <>
      {children({ moreItems: items, headerTools, openSong: (ref) => setSong(ref) })}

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
      {canEdit && sheet === 'compare' ? (
        <CompareSheet plan={plan} api={api} now={now} thisTime={props.time} onClose={close} onCopyChanges={() => setSheet('copy')} />
      ) : null}
      {canEdit && sheet === 'copy' ? <CopyChangesSheet plan={plan} api={api} now={now} thisTime={props.time} onClose={close} onDone={done('copy')} /> : null}
      {canEdit && sheet === 'delete' ? (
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
