import type { HostId } from '@/connect-ai/own/connect-ai';
import type { ConnectedAssistant } from './connectedAssistants';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MS_PER_DAY = 86_400_000;

const KNOWN_HOSTS: ReadonlyMap<string, HostId> = new Map<string, HostId>([
  ['Claude', 'claude'],
  ['ChatGPT', 'chatgpt'],
  ['Codex', 'codex'],
  // The Gemini choice of the button connects through Google's Antigravity, which gives its own name.
  ['Antigravity', 'gemini'],
]);

const HOST_ORDER: readonly HostId[] = ['claude', 'chatgpt', 'codex', 'gemini'];

function localDayIndex(ms: number): number {
  const date = new Date(ms);
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY);
}

/** Formats an epoch timestamp in the device's local time zone, adding the year only when it differs from now. */
export function formatAssistantDate(ms: number, now: number): string {
  if (!Number.isFinite(ms) || !Number.isFinite(now)) return '';
  const date = new Date(ms);
  const current = new Date(now);
  const day = date.getDate();
  const month = MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return year === current.getFullYear() ? `${day} ${month}` : `${day} ${month} ${year}`;
}

/** Formats when an assistant was last used relative to today in the device's local time zone. */
export function formatAssistantUsed(lastUsed: number | null, now: number): string {
  if (lastUsed == null || !Number.isFinite(lastUsed) || !Number.isFinite(now)) return 'never used';
  const days = localDayIndex(now) - localDayIndex(lastUsed);
  if (days <= 0) return 'used today';
  if (days === 1) return 'used yesterday';
  if (days < 14) return `used ${days} days ago`;
  if (days < 60) return `used ${Math.floor(days / 7)} weeks ago`;
  return `used ${Math.floor(days / 30)} months ago`;
}

export function formatAssistantMeta(
  assistant: Pick<ConnectedAssistant, 'since' | 'lastUsed'> & Partial<Pick<ConnectedAssistant, 'checked' | 'sendsTo'>>,
  now: number,
): string {
  const since = formatAssistantDate(assistant.since, now);
  const used = formatAssistantUsed(assistant.lastUsed, now);
  const sendsTo = !assistant.checked && assistant.sendsTo ? `sends to ${assistant.sendsTo}` : '';
  return [since && `Since ${since}`, used, sendsTo].filter(Boolean).join(' · ');
}

/** Returns the built-in host IDs represented by checked assistants with exact matching names. */
export function connectedHostIds(assistants: readonly ConnectedAssistant[]): HostId[] {
  const found = new Set<HostId>();
  for (const assistant of assistants) {
    if (!assistant.checked) continue;
    const hostId = KNOWN_HOSTS.get(assistant.name);
    if (hostId) found.add(hostId);
  }
  return HOST_ORDER.filter((id) => found.has(id));
}
