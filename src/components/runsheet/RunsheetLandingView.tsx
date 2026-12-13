'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from 'react-query';
import {
  HiCalendarDays,
  HiMapPin,
  HiArrowRight,
  HiPlus,
  HiMagnifyingGlass,
  HiXMark,
  HiDocumentText,
  HiLockClosed,
  HiLightBulb,
} from 'react-icons/hi2';
import type { RunsheetChannelOption } from '@/server-actions/rockGetAvailableRunsheetChannels';
import type { RunsheetDetails } from '@/types/Runsheet';
import { ALL_CAMPUSES, extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import {
  extractChannelTime,
  formatChannelDateDisplay,
  extractChannelTitleDisplay,
  partitionRunsheetChannelsByRecency,
  sortRunsheetChannels,
} from '@/lib/runsheetDate';
import { groupRunsheetEvents, type RunsheetEventGroup } from '@/lib/runsheetEvents';
import { formatWordyDate } from '@/lib/growRunsheets';
import {
  prefetchRunsheetDetails,
  runsheetQueryKeys,
} from './runsheetQueries';
import { getRunsheetKind, RUNSHEET_KIND_LABELS, RUNSHEET_KIND_ORDER } from '@/lib/runsheetKind';
import {
  getRunsheetKindPreference,
  setRunsheetKindPreference,
  type RunsheetKindPreference,
} from '@/lib/userPreferences';

import { EventSuggestionsPanel } from './EventSuggestionsPanel';
import { SuggestEventForm } from './SuggestEventButton';
import {
  CampusSwitcher,
  getCampusSwitcherPreference,
  hasAllCampusAccess,
  setCampusSwitcherPreference,
  type CampusSwitcherValue,
} from './CampusSwitcher';

export interface RunsheetLandingViewProps {
  channels: RunsheetChannelOption[];
  isLoading: boolean;
  /** The channel list failed to load, so an empty list says nothing about access. */
  loadFailed?: boolean;
  canEdit: boolean;
  showArchived: boolean;
  onToggleShowArchived?: (show: boolean) => void;
  onSelectChannel: (channelId: number) => void;
  onCreateNew?: () => void;
  onEditTemplate?: (campus: RunsheetCampusCode) => void;
  /** Campuses whose master template this user may edit. */
  templateCampuses?: RunsheetCampusCode[];
  onPrefetchChannel?: (channelId: number) => void;
  accessScope?: string;
  /** `access.runsheetCampuses`: the campus switcher shows only when it includes 'ALL'. */
  runsheetCampuses?: string[];
  /** Home campus derived from signed-in user identity (e.g. contact.campusId or access.campusIds). */
  homeCampus?: RunsheetCampusCode | null;
  /** Stable signed-in identity used to isolate session-only campus preferences. */
  preferenceOwner?: string | null;
  /** Campuses this viewer may suggest events for. Empty hides the suggest controls. */
  suggestCampuses?: RunsheetCampusCode[];
  /** Campuses this editor may review event suggestions for. Empty hides the review panel. */
  reviewCampuses?: RunsheetCampusCode[];
  /** An editor accepted a suggestion: open the first created session. */
  onSuggestionAccepted?: (channelId: number) => void;
}

function getCampusBadgeStyle(campus: string | null) {
  switch (campus) {
    case 'MNL':
      return {
        label: 'MNL',
        className: 'bg-blue-50 text-blue-700 border-blue-200/80 ring-1 ring-blue-500/10',
      };
    case 'BNE':
      return {
        label: 'BNE',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 ring-1 ring-emerald-500/10',
      };
    case 'SEL':
      return {
        label: 'SEL',
        className: 'bg-purple-50 text-purple-700 border-purple-200/80 ring-1 ring-purple-500/10',
      };
    default:
      return {
        label: campus || 'Service',
        className: 'bg-slate-100 text-slate-700 border-slate-200 ring-1 ring-slate-400/10',
      };
  }
}

interface RunsheetCardProps {
  channel: RunsheetChannelOption;
  accessScope: string;
  onSelect: (id: number) => void;
  onPrefetch: (id: number) => void;
}

function RunsheetCard({ channel, accessScope, onSelect, onPrefetch }: RunsheetCardProps) {
  const queryClient = useQueryClient();
  const campus = extractRunsheetCampus(channel.name);
  const campusStyle = getCampusBadgeStyle(campus);
  const titleDisplay = extractChannelTitleDisplay(channel.name);
  const dateDisplay = formatChannelDateDisplay(channel.name);
  const timeDisplay = channel.time || extractChannelTime(channel.name);

  // Check if detail data is already in cache
  const cachedDetails = queryClient.getQueryData<{ success: boolean; data?: RunsheetDetails }>(
    runsheetQueryKeys.details(channel.id, accessScope),
  );
  const itemCount = cachedDetails?.data?.items?.length;

  return (
    <button
      type="button"
      onClick={() => onSelect(channel.id)}
      onMouseEnter={() => onPrefetch(channel.id)}
      onFocus={() => onPrefetch(channel.id)}
      data-testid={`runsheet-card-${channel.id}`}
      data-channel-id={channel.id}
      aria-label={`Select runsheet ${channel.name}`}
      className="group relative flex flex-col justify-between w-full min-h-[170px] p-5 rounded-2xl border border-slate-200/90 bg-white text-left transition-all duration-200 shadow-xs hover:shadow-lg hover:border-blue-400 hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 cursor-pointer"
    >
      <div>
        {/* Top Header Row: Time + Campus Pill inline on left, Location floating on top right */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 group-hover:text-blue-600 transition-colors">
              {timeDisplay || titleDisplay || channel.name}
            </h3>
            <span
              className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold tracking-wide uppercase shrink-0 ${campusStyle.className}`}
            >
              {campusStyle.label}
            </span>
          </div>
          {titleDisplay && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-0.5 text-xs font-semibold text-slate-700 max-w-[140px] sm:max-w-[170px] truncate shrink-0">
              <HiMapPin className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <span className="truncate">{titleDisplay}</span>
            </span>
          )}
        </div>

        {/* Date below time & campus */}
        {dateDisplay && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <HiCalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span>{dateDisplay}</span>
          </p>
        )}
      </div>

      {/* Card Footer */}
      {/* `justify-end` when there is no segment count, so "Open" stays on the right
          instead of sliding to the left edge of an otherwise empty footer row. */}
      <div
        className={`mt-4 pt-3 border-t border-slate-100 flex items-center text-xs ${
          itemCount !== undefined ? 'justify-between' : 'justify-end'
        }`}
      >
        {itemCount !== undefined && (
          <span className="inline-flex items-center gap-1 font-medium text-slate-500">
            <HiDocumentText className="h-3.5 w-3.5 text-blue-500" />
            <span>{itemCount} {itemCount === 1 ? 'segment' : 'segments'}</span>
          </span>
        )}

        <span className="inline-flex items-center gap-1 font-semibold text-blue-600 group-hover:text-blue-700">
          <span>Open</span>
          <HiArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
        </span>
      </div>
    </button>
  );
}

interface RunsheetEventGroupCardProps {
  group: RunsheetEventGroup;
  channels: RunsheetChannelOption[];
  accessScope: string;
  onSelect: (id: number) => void;
  onPrefetch: (id: number) => void;
}

function RunsheetEventGroupCard({
  group,
  channels,
  accessScope,
  onSelect,
  onPrefetch,
}: RunsheetEventGroupCardProps) {
  const queryClient = useQueryClient();
  const campusStyle = getCampusBadgeStyle(group.campus);
  const dateDisplay = formatChannelDateDisplay(channels[0]?.name || '') || formatWordyDate(group.date);

  return (
    <div
      data-testid={`runsheet-event-group-${group.key}`}
      className="flex flex-col justify-between w-full min-h-[170px] p-5 rounded-2xl border border-slate-200/90 bg-white text-left shadow-xs space-y-3"
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h3 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 break-words">
              {group.title}
            </h3>
            <span
              className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold tracking-wide uppercase shrink-0 ${campusStyle.className}`}
            >
              {campusStyle.label}
            </span>
          </div>
          <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-600 shrink-0">
            {channels.length} sessions
          </span>
        </div>

        {dateDisplay && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <HiCalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span>{dateDisplay}</span>
          </p>
        )}
      </div>

      <div className="pt-2 border-t border-slate-100 space-y-1.5">
        {channels.map((channel) => {
          const timeDisplay = channel.time || extractChannelTime(channel.name) || channel.name;
          const cachedDetails = queryClient.getQueryData<{ success: boolean; data?: RunsheetDetails }>(
            runsheetQueryKeys.details(channel.id, accessScope),
          );
          const itemCount = cachedDetails?.data?.items?.length;

          return (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelect(channel.id)}
              onMouseEnter={() => onPrefetch(channel.id)}
              onFocus={() => onPrefetch(channel.id)}
              data-testid={`runsheet-card-${channel.id}`}
              data-channel-id={channel.id}
              aria-label={`Select runsheet ${channel.name}`}
              className="group flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-left transition-all hover:border-blue-400 hover:bg-blue-50/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-bold text-slate-900 group-hover:text-blue-700">
                  {timeDisplay}
                </span>
                {itemCount !== undefined && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                    <HiDocumentText className="h-3 w-3 text-blue-500" />
                    <span>{itemCount}</span>
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 group-hover:text-blue-700 shrink-0">
                <span>Open</span>
                <HiArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RunsheetCardSkeleton() {
  return (
    <div className="flex flex-col justify-between w-full min-h-[160px] p-5 rounded-2xl border border-slate-200 bg-white shadow-xs animate-pulse">
      <div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-7 w-20 rounded-lg bg-slate-200" />
            <div className="h-5 w-12 rounded-lg bg-slate-200" />
          </div>
          <div className="h-5 w-24 rounded-lg bg-slate-200" />
        </div>
        <div className="mt-2.5">
          <div className="h-3.5 w-28 rounded bg-slate-100" />
        </div>
      </div>
      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
        <div className="h-3.5 w-20 rounded bg-slate-100" />
        <div className="h-3.5 w-14 rounded bg-slate-200" />
      </div>
    </div>
  );
}

export function RunsheetLandingView({
  channels,
  isLoading,
  loadFailed = false,
  canEdit,
  showArchived,
  onToggleShowArchived,
  onSelectChannel,
  onCreateNew,
  onEditTemplate,
  templateCampuses = [],
  onPrefetchChannel,
  accessScope = 'anonymous',
  runsheetCampuses,
  homeCampus = null,
  preferenceOwner = null,
  suggestCampuses = [],
  reviewCampuses = [],
  onSuggestionAccepted,
}: RunsheetLandingViewProps) {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const showCampusSwitcher = hasAllCampusAccess(runsheetCampuses);
  const [selectedCampus, setSelectedCampus] = useState<CampusSwitcherValue>(homeCampus ?? ALL_CAMPUSES);
  useEffect(() => {
    // Reset to this user's home campus if the tab previously belonged to someone else.
    setSelectedCampus(getCampusSwitcherPreference(preferenceOwner) ?? homeCampus ?? ALL_CAMPUSES);
  }, [preferenceOwner, homeCampus]);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [selectedKind, setSelectedKind] = useState<RunsheetKindPreference>('all');
  useEffect(() => setSelectedKind(getRunsheetKindPreference()), []);

  const distinctKinds = useMemo(() => {
    const present = new Set(channels.map((c) => getRunsheetKind(c.name)));
    return RUNSHEET_KIND_ORDER.filter((k) => present.has(k));
  }, [channels]);

  const effectiveKind = selectedKind !== 'all' && !distinctKinds.includes(selectedKind) ? 'all' : selectedKind;

  // No campus scope and nothing rostered or Grow-matched to show.
  const hasNoAccess = !isLoading && !loadFailed && channels.length === 0 && !runsheetCampuses?.length;
  // Only Global users can browse more than their authorized campus.
  const campusFilter = showCampusSwitcher
    ? selectedCampus
    : runsheetCampuses?.length === 1 ? runsheetCampuses[0] : 'ALL';

  // Editors review suggestions for the campus in view, limited to campuses they may edit.
  const panelCampuses = useMemo(
    () => (campusFilter === 'ALL' ? reviewCampuses : reviewCampuses.filter((c) => c === campusFilter)),
    [reviewCampuses, campusFilter],
  );

  // Preload top 5 active runsheets under the effective campus/kind filter
  useEffect(() => {
    const matchingChannels = channels.filter((c) => {
      if (campusFilter !== 'ALL' && extractRunsheetCampus(c.name) !== campusFilter) {
        return false;
      }
      if (effectiveKind !== 'all' && getRunsheetKind(c.name) !== effectiveKind) {
        return false;
      }
      return true;
    });

    if (matchingChannels.length > 0) {
      const sortedChannels = sortRunsheetChannels(matchingChannels);
      const topChannels = sortedChannels.slice(0, 5);
      topChannels.forEach((ch) => {
        if (onPrefetchChannel) {
          onPrefetchChannel(ch.id);
        } else {
          prefetchRunsheetDetails(queryClient, ch.id, accessScope);
        }
      });
    }
  }, [channels, campusFilter, effectiveKind, accessScope, queryClient, onPrefetchChannel]);

  const handlePrefetch = (channelId: number) => {
    if (onPrefetchChannel) {
      onPrefetchChannel(channelId);
    } else {
      prefetchRunsheetDetails(queryClient, channelId, accessScope);
    }
  };

  // Filter channels by search and campus, sorted chronologically with time signatures
  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = channels.filter((c) => {
      if (campusFilter !== 'ALL' && extractRunsheetCampus(c.name) !== campusFilter) {
        return false;
      }
      if (effectiveKind !== 'all' && getRunsheetKind(c.name) !== effectiveKind) {
        return false;
      }
      if (!q) return true;
      const rawName = c.name.toLowerCase();
      const time = (c.time || '').toLowerCase();
      const dateStr = (formatChannelDateDisplay(c.name) || '').toLowerCase();
      return rawName.includes(q) || time.includes(q) || dateStr.includes(q);
    });
    const { upcoming, past } = partitionRunsheetChannelsByRecency(matches);
    return [...sortRunsheetChannels(upcoming), ...sortRunsheetChannels(past, 'desc')];
  }, [channels, searchQuery, campusFilter, effectiveKind]);

  // Group multi-session special events together while preserving chronological order.
  // Sunday and other scheduled service channels (youth, kids, grow) always render
  // as separate cards.
  const landingItems = useMemo(() => {
    const channelById = new Map<number, RunsheetChannelOption>();
    const specialEventChannels: RunsheetChannelOption[] = [];
    for (const channel of filteredChannels) {
      channelById.set(channel.id, channel);
      if (getRunsheetKind(channel.name) === 'other') {
        specialEventChannels.push(channel);
      }
    }

    const channelToGroup = new Map<number, RunsheetEventGroup>();
    for (const group of groupRunsheetEvents(specialEventChannels)) {
      if (group.sessions.length < 2) continue;
      for (const session of group.sessions) {
        channelToGroup.set(session.channelId, group);
      }
    }

    const items: Array<
      | { type: 'single'; channel: RunsheetChannelOption }
      | { type: 'group'; group: RunsheetEventGroup; channels: RunsheetChannelOption[] }
    > = [];
    const emittedGroups = new Set<string>();

    for (const channel of filteredChannels) {
      const group = channelToGroup.get(channel.id);
      if (!group) {
        items.push({ type: 'single', channel });
        continue;
      }
      if (emittedGroups.has(group.key)) continue;
      emittedGroups.add(group.key);
      // Populate sessions in chronological order from group.sessions even when
      // archived/past channels are sorted descending in filteredChannels.
      const orderedChannels = group.sessions
        .map((s) => channelById.get(s.channelId))
        .filter((c): c is RunsheetChannelOption => Boolean(c));
      items.push({ type: 'group', group, channels: orderedChannels });
    }

    return items;
  }, [filteredChannels]);

  return (
    <div className="w-full max-w-6xl mx-auto py-3 sm:py-5 px-1 space-y-3.5 sm:space-y-4">
      {/* Hero Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/60 text-xs font-semibold text-blue-700 mb-1.5">
            <HiCalendarDays className="h-3.5 w-3.5" />
            <span>Service Schedule</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Select a Runsheet
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-xl">
            Choose an upcoming service schedule to view segment timings, audio/visual cues, and live details.
          </p>
        </div>
        {canEdit && onEditTemplate && templateCampuses.length > 0 && (
          <div className="relative shrink-0">
            <button
              type="button"
              aria-haspopup={templateCampuses.length > 1 ? 'menu' : undefined}
              aria-expanded={templateCampuses.length > 1 ? templateMenuOpen : undefined}
              onClick={() => {
                if (templateCampuses.length === 1) onEditTemplate(templateCampuses[0]);
                else setTemplateMenuOpen((open) => !open);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-50 cursor-pointer"
            >
              <HiDocumentText className="h-4 w-4 text-slate-400" />
              <span>Edit Master Template</span>
            </button>
            {templateMenuOpen && templateCampuses.length > 1 && (
              <div role="menu" className="absolute right-0 z-20 mt-1 w-32 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                {templateCampuses.map((campus) => (
                  <button
                    key={campus}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setTemplateMenuOpen(false);
                      onEditTemplate(campus);
                    }}
                    className="block w-full px-3 py-1.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {campus}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {panelCampuses.length > 0 && (
        <EventSuggestionsPanel campuses={panelCampuses} onAccepted={onSuggestionAccepted} />
      )}

      {/* Filter & Controls Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl border border-slate-200/80 bg-white shadow-xs">
        {/* Search input */}
        <div className="relative flex-1 min-w-[200px]">
          <HiMagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by campus, service time, or date..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 pl-9 pr-8 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded"
            >
              <HiXMark className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {showCampusSwitcher && (
          <CampusSwitcher
            value={selectedCampus}
            onChange={(campus) => {
              setSelectedCampus(campus);
              setCampusSwitcherPreference(campus, preferenceOwner);
            }}
          />
        )}

        {/* Kind Filter Pills (if more than 1 kind) */}
        {distinctKinds.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto py-0.5">
            {(['all', ...distinctKinds] as RunsheetKindPreference[]).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  setSelectedKind(kind);
                  setRunsheetKindPreference(kind);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  effectiveKind === kind
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {kind === 'all' ? 'All' : RUNSHEET_KIND_LABELS[kind]}
              </button>
            ))}
          </div>
        )}

        {/* Archived Toggle */}
        {canEdit && onToggleShowArchived && (
          <label className="flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-slate-700 select-none whitespace-nowrap px-1">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => onToggleShowArchived(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
            />
            <span>Show Archived</span>
          </label>
        )}
      </div>

      {suggestCampuses.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            aria-expanded={suggestOpen}
            onClick={() => setSuggestOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-50 cursor-pointer"
          >
            <HiLightBulb className="h-4 w-4 text-amber-500" />
            <span>{suggestOpen ? 'Hide event suggestions' : "Can't find an event? Suggest one"}</span>
          </button>
          {suggestOpen && (
            <SuggestEventForm
              campuses={suggestCampuses}
              homeCampus={homeCampus}
              onOpenSession={onSelectChannel}
            />
          )}
        </div>
      )}

      {/* Grid of Runsheet Cards */}
      {hasNoAccess ? (
        <div
          data-testid="runsheet-no-access"
          className="flex flex-col items-center justify-center p-12 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-white/60"
        >
          <div className="p-3 rounded-full bg-slate-100 text-slate-400 mb-3">
            <HiLockClosed className="h-8 w-8" />
          </div>
          <h3 className="text-base font-bold text-slate-900">No campus access</h3>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 max-w-sm">
            Your account isn&apos;t linked to a campus, and no rostered or Grow runsheets are scheduled for you
            right now. If you expected to see runsheets here, ask your campus staff for access.
          </p>
          {canEdit && onCreateNew && (
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <HiPlus className="h-4 w-4" />
              <span>Create New Runsheet</span>
            </button>
          )}
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 xl:gap-5">
          <RunsheetCardSkeleton />
          <RunsheetCardSkeleton />
          <RunsheetCardSkeleton />
          <RunsheetCardSkeleton />
          <RunsheetCardSkeleton />
          <RunsheetCardSkeleton />
        </div>
      ) : filteredChannels.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-12 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-white/60">
          <div className="p-3 rounded-full bg-slate-100 text-slate-400 mb-3">
            <HiCalendarDays className="h-8 w-8" />
          </div>
          <h3 className="text-base font-bold text-slate-900">
            {searchQuery ? 'No matching runsheets found' : 'No upcoming runsheets'}
          </h3>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 max-w-sm">
            {searchQuery
              ? `No runsheets matched "${searchQuery}". Try adjusting your search query.`
              : campusFilter !== 'ALL'
                ? `There are currently no active runsheets scheduled for ${campusFilter}.`
                : 'There are currently no active runsheets scheduled for your campus.'}
          </p>
          {canEdit && onCreateNew && (
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <HiPlus className="h-4 w-4" />
              <span>Create New Runsheet</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 xl:gap-5">
          {landingItems.map((item) =>
            item.type === 'group' ? (
              <RunsheetEventGroupCard
                key={item.group.key}
                group={item.group}
                channels={item.channels}
                accessScope={accessScope}
                onSelect={onSelectChannel}
                onPrefetch={handlePrefetch}
              />
            ) : (
              <RunsheetCard
                key={item.channel.id}
                channel={item.channel}
                accessScope={accessScope}
                onSelect={onSelectChannel}
                onPrefetch={handlePrefetch}
              />
            ),
          )}

          {/* Quick Create Card if Editor */}
          {canEdit && onCreateNew && (
            <button
              type="button"
              onClick={onCreateNew}
              className="group flex flex-col items-center justify-center min-h-[170px] p-5 rounded-2xl border-2 border-dashed border-slate-300 hover:border-slate-400 bg-slate-50/50 hover:bg-slate-100/60 text-slate-600 transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <div className="p-3 rounded-full bg-white border border-slate-200 text-slate-700 group-hover:scale-110 group-hover:text-blue-600 shadow-xs transition-all">
                <HiPlus className="h-6 w-6" />
              </div>
              <span className="mt-3 text-xs sm:text-sm font-bold text-slate-800 group-hover:text-blue-600 transition-colors">
                + Create New Runsheet
              </span>
              <span className="mt-0.5 text-xs text-slate-500">
                Setup a new service schedule
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
