/**
 * Runsheet 542: what the workspace and the editor need to know of the other service's editor, without loading
 * it. It is edited over Compare; this service stays where it is.
 */
import { createContext } from 'react';
import { compactName, type CompareService, type CompareSlot } from '@/v3/actions/compareModel';
import { formatServiceTime } from '@/v3/actions/services';
import type { CompareSet } from '@/v3/actions/useCompareSet';

/**
 * Told of a tap in compare: which service, activity and control. It answers with how to open that activity's
 * editor here, or null when the tap goes to the service's page as before. `leave` goes there after all, for
 * changes that turn out to be waiting.
 */
export type EditOther = (compare: CompareSet, channelId: number, activityId: number | undefined, control: string | undefined) => ((leave: () => void) => void) | null;

/** True for the address of one activity of a service, as compare links it. */
export function namesActivity(href: string): boolean {
  const url = new URL(href, window.location.href);
  return /^\/services\/\d+$/.test(url.pathname) && url.searchParams.has('activity');
}

/** Over Compare the editor's heading names whose activity it is ("4PM"). Unset everywhere else. */
export const EditorServiceContext = createContext<string | undefined>(undefined);

/** What a service's Compare column is headed with. A name without a time takes its plan's start, as the column does. */
export function columnName(slot: CompareSlot, reference: CompareService): string {
  const { service } = slot;
  const start = !service.time && slot.status === 'ready' && slot.plan.serviceStart ? formatServiceTime(slot.plan.serviceStart) : '';
  return compactName(start ? { ...service, time: start } : service, reference) || service.title || 'Service';
}

let covering = 0;

/** While the other service's editor is open, this service's Save and Undo keys do nothing. */
export const keysCovered = () => covering > 0;

export function coverKeys(): () => void {
  covering += 1;
  return () => {
    covering -= 1;
  };
}
