/**
 * Runsheet 542: what the workspace and the editor need to know of the other service's editor, without loading
 * it. It is edited over Compare; this service stays where it is.
 */
import { createContext } from 'react';
import { compactName, type CompareService, type CompareSlot } from '@/v3/actions/compareModel';
import { formatServiceTime } from '@/v3/actions/services';

/**
 * How a tap on another service's activity opens its editor here. Null when it cannot: the tap then goes to that
 * service's page. `leave` goes there after all, for changes that turn out to be waiting.
 */
export type EditOther = (channelId: number, activityId: number) => ((opener: HTMLElement | null, leave: () => void) => void) | null;

/** The service and activity an activity's link on Compare names, else null. */
export function comparedActivity(href: string): { channelId: number; activityId: number } | null {
  const url = new URL(href, window.location.href);
  const service = url.pathname.match(/^\/services\/(\d+)$/)?.[1];
  const activity = url.searchParams.get('activity');
  return service === undefined || activity === null ? null : { channelId: Number(service), activityId: Number(activity) };
}

/** True for a link to another service's activity whose editor opens here: following it leaves nothing. */
export function opensOver(href: string, channelId: number, editOther: EditOther | undefined): boolean {
  const named = comparedActivity(href);
  return named !== null && named.channelId !== channelId && Boolean(editOther?.(named.channelId, named.activityId));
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
