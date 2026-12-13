'use client';

import { useEffect, useId, useState } from 'react';
import { formatChannelDateSortKey } from '@/lib/runsheetDate';
import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { rockFindRunsheetChannelsByDate, type RunsheetChannelOption } from '@/server-actions/rockGetAvailableRunsheetChannels';

export interface ExistingRunsheetLookupProps {
  lookupDateScoped?: boolean;
  existingChannels?: readonly RunsheetChannelOption[];
  existingChannelsLoading?: boolean;
  existingChannelsFailed?: boolean;
  onOpenExisting?: (channelId: number) => void;
}

export function normalizeRunsheetTitle(title: string): string {
  return title.split('//').map((part) => part.trim().replace(/\s+/g, ' ').toLowerCase()).join('//');
}

export function useExistingRunsheetLookup(date: string, campus: RunsheetCampusCode | null, props: ExistingRunsheetLookupProps) {
  const enabled = Boolean(props.lookupDateScoped && props.onOpenExisting && date);
  const key = `${campus || ''}:${date}`;
  const [result, setResult] = useState<{ key: string; channels: RunsheetChannelOption[]; success: boolean }>();
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setResult(undefined);
    rockFindRunsheetChannelsByDate(date, campus)
      .then((response) => { if (!cancelled) setResult({ key, ...response }); })
      .catch(() => { if (!cancelled) setResult({ key, channels: [], success: false }); });
    return () => { cancelled = true; };
  }, [enabled, date, campus, key]);
  if (!enabled) return {
    channels: props.existingChannels || [],
    loading: Boolean(props.existingChannelsLoading),
    failed: Boolean(props.existingChannelsFailed),
  };
  return {
    channels: result?.key === key ? result.channels : [],
    loading: result?.key !== key,
    failed: result?.key === key && !result.success,
  };
}

interface ExistingRunsheetsSectionProps extends ExistingRunsheetLookupProps {
  date: string;
  campus: RunsheetCampusCode | null;
  exactMatch?: RunsheetChannelOption;
  disabled?: boolean;
}

/** Searches only the already-authorized picker list; selection is an ordinary view navigation. */
export function ExistingRunsheetsSection({
  date,
  campus,
  exactMatch,
  disabled,
  existingChannels = [],
  existingChannelsLoading = false,
  existingChannelsFailed = false,
  onOpenExisting,
}: ExistingRunsheetsSectionProps) {
  const searchId = useId();
  const [existingSearch, setExistingSearch] = useState('');
  const normalizedSearch = existingSearch.trim().toLowerCase();
  const relatedChannels = existingChannels.filter((channel) =>
    channel.id !== exactMatch?.id &&
    formatChannelDateSortKey(channel.name) === date &&
    (!campus || extractRunsheetCampus(channel.name) === campus) &&
    (!normalizedSearch || channel.name.toLowerCase().includes(normalizedSearch)),
  );

  if (!onOpenExisting) return null;
  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50 p-3" aria-label="Existing runsheets">
      {exactMatch && (
        <div className="mb-3 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm">
          <p className="font-semibold text-blue-950">This runsheet already exists.</p>
          <button
            type="button"
            onClick={() => onOpenExisting(exactMatch.id)}
            disabled={disabled}
            className="mt-1 break-words text-left font-semibold text-blue-800 underline underline-offset-2 disabled:opacity-50"
          >
            Open {exactMatch.name}
          </button>
        </div>
      )}
      <label htmlFor={searchId} className="mb-1 block text-sm font-semibold text-slate-800">
        Find an existing runsheet for this date
      </label>
      <input
        id={searchId}
        type="search"
        value={existingSearch}
        onChange={(event) => setExistingSearch(event.target.value)}
        onKeyDown={(event) => {
          // This field filters existing runsheets; Enter must not create one.
          if (event.key === 'Enter') event.preventDefault();
        }}
        placeholder="Search by event or session name"
        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
      />
      {existingChannelsFailed ? (
        <p className="mt-2 text-xs text-slate-600">The existing runsheet list could not load.</p>
      ) : existingChannelsLoading ? (
        <p role="status" className="mt-2 text-xs text-slate-600">Loading existing runsheets…</p>
      ) : relatedChannels.length > 0 ? (
        <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto">
          {relatedChannels.map((channel) => (
            <li key={channel.id}>
              <button
                type="button"
                onClick={() => onOpenExisting(channel.id)}
                disabled={disabled}
                className="w-full break-words rounded-md px-2 py-1.5 text-left text-sm font-medium text-blue-800 hover:bg-blue-50 disabled:opacity-50"
              >
                Open {channel.name}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-slate-600">No {exactMatch ? 'other ' : ''}matching runsheets in the current list.</p>
      )}
    </section>
  );
}
