import 'server-only';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import type { GrowSchedule } from '@/lib/growRunsheets';
import { AUTH_REQUIRED_ERROR, SIGNED_OUT_SAVE_MESSAGE, isSignedOutError } from '@/lib/signedOut';
import { canUserEditRunsheet, hasGrowRole } from '@/lib/permissions';
import { assertChannelAnswer } from '@/lib/rockChannelAnswer';
import { isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { hasActiveFillToken } from '@/lib/v3/global/fillToken';
import {
  canEditRunsheetChannel,
  canViewRunsheetChannel,
  globalRosteredOccurrences,
} from '@/lib/runsheetChannelAccess';
import type { V3StoreActor } from '@/lib/v3/store/types';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { fetchGlobalSchedules } from '@/server-actions/v3/global/rockGlobalSchedules';
import {
  assertRunsheetEditAccess,
  assertRunsheetViewAccess,
  isRockNotFound,
} from '@/server-actions/runsheetAuthorization';

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;
const LOOKUP_ATTEMPTS = 2;

const INVALID_CHANNEL_ERROR = 'Invalid channel id.';
const NOT_FOUND_ERROR = 'This runsheet no longer exists. It may have been deleted already.';
const LOOKUP_FAILED_ERROR = 'Could not verify your access to this runsheet right now. Please try again.';
const INVALID_ACTOR_ERROR = 'Unauthorized: Could not identify your Rock person record.';

type ResolvedSession = Awaited<ReturnType<typeof getRockSession>>;

export type V3ChannelAccessResult =
  | {
      allowed: true;
      session: ResolvedSession;
      actor: V3StoreActor;
      channelName: string;
      canEdit: boolean;
    }
  | {
      allowed: false;
      error: string;
      notFound?: boolean;
      /** Rock could not be read, so this refusal does not say that the caller may not. */
      lookupFailed?: true;
    };

type ChannelLookup =
  | { status: 'found'; name: string; guid?: string | null }
  | { status: 'filling' }
  | { status: 'missing' }
  | { status: 'not-runsheet' };

export const PG_INT4_MAX = 2_147_483_647;

export function isValidChannelId(channelId: number): boolean {
  return Number.isSafeInteger(channelId) && channelId > 0 && channelId <= PG_INT4_MAX;
}

const ASSISTANT_NAME_MAX = 40;

/** A name from outside, made safe to show in brackets after a person's own: no control characters, no brackets, short. */
function assistantName(raw: string | undefined): string {
  const plain = (raw ?? '').replace(/[\p{C}\p{Zl}\p{Zp}\p{Ps}\p{Pe}<>]/gu, '').trim();
  return Array.from(plain).slice(0, ASSISTANT_NAME_MAX).join('').trim();
}

/**
 * Extracts a verified actor (`personId` and `displayName`) from the resolved Rock session.
 * Returns `null` if the session has no valid positive person id.
 */
export function extractActorFromSession(session: ResolvedSession): V3StoreActor | null {
  const rawPersonId = session.personId || session.contact?.id || 0;
  if (!Number.isSafeInteger(rawPersonId) || rawPersonId <= 0) {
    return null;
  }

  const contact = session.contact;
  const fullName = contact?.fullName?.trim();
  const combinedName = [contact?.nickName?.trim() || contact?.firstName?.trim(), contact?.lastName?.trim()]
    .filter(Boolean)
    .join(' ')
    .trim();
  const email = contact?.email?.trim();

  const name = fullName || combinedName || email || `Person #${rawPersonId}`;
  const assistant = assistantName(session.assistant);
  return {
    personId: rawPersonId,
    displayName: assistant ? `${name} (with ${assistant})` : name,
  };
}

async function resolveRunsheetChannelName(channelId: number, cached = false): Promise<ChannelLookup> {
  for (let attempt = 1; ; attempt++) {
    try {
      const channel = (await rockGet(`/ContentChannels/${channelId}`, undefined, !cached, cached ? { cacheMissing: true } : undefined)) as {
        Name?: string;
        Guid?: string | null;
        ForeignId?: number | string | null;
        ContentChannelTypeId?: number;
      };
      // Rock answers a channel that is not there with 404. An empty answer is a failed read.
      assertChannelAnswer(channel, channelId);
      if (channel.ContentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) {
        return { status: 'not-runsheet' };
      }
      // A Global channel still carrying its fill token is partially seeded: not found until it clears.
      if (typeof channel.Name === 'string' && isGlobalRunsheetTitle(channel.Name) && hasActiveFillToken(channel)) {
        return { status: 'filling' };
      }
      return typeof channel.Name === 'string' && channel.Name.trim()
        ? { status: 'found', name: channel.Name.trim(), guid: typeof channel.Guid === 'string' ? channel.Guid : null }
        : { status: 'not-runsheet' };
    } catch (error) {
      if (isRockNotFound(error)) return { status: 'missing' };
      if (attempt >= LOOKUP_ATTEMPTS) throw error;
    }
  }
}

export interface V3ChannelViewAccessOptions {
  /**
   * Read the Grow schedules from the shared cache instead of live. Only for actions the client calls
   * on a repeating timer (presence heartbeat, change-log poll), which must not add a live Rock read
   * per tick. Page-open and edit checks leave this off, so a course Rock just ended counts at once.
   */
  cachedGrowSchedules?: boolean;
  /**
   * Read the channel (its name decides campus and Grow access) through the shared Rock read cache,
   * at most ROCK_CACHE_TTL_SECONDS old (30 s by default, never above the 300 s authorization cap).
   * A rename made in this app clears that cache at once, since every Rock write does; a rename made
   * straight in Rock can keep the old name for that long. Rock's 404 is kept the same way, so that a missing runsheet
   * and one of another campus are refused after the same reads (issue 404). Only for `v3PollChannel`, which nothing but
   * the timer calls: never for opening a page, reading history, Copy Changes or an edit.
   */
  cachedChannelName?: boolean;
}

/** The access-check options for `v3PollChannel`, the read an open service repeats on a timer. */
export const POLL_ACCESS: V3ChannelViewAccessOptions = { cachedGrowSchedules: true, cachedChannelName: true };

/**
 * Verifies the caller is authenticated and has view access to the specific runsheet channel,
 * passing through the existing `assertRunsheetViewAccess` gate and campus/Grow channel rules.
 * Grow schedules are read live unless `options.cachedGrowSchedules` is set.
 */
export async function requireV3ChannelViewAccess(
  channelId: number,
  options: V3ChannelViewAccessOptions = {},
): Promise<V3ChannelAccessResult> {
  if (!isValidChannelId(channelId)) {
    return { allowed: false, error: INVALID_CHANNEL_ERROR };
  }

  let session: ResolvedSession;
  try {
    session = await getRockSession();
  } catch (error) {
    if (isSignedOutError(error)) return { allowed: false, error: AUTH_REQUIRED_ERROR };
    // Rock or Auth0 did not answer: nothing is handed out, but it is no refusal either, and trying again may work.
    console.warn('[v3-store-access] session lookup failed', error instanceof Error ? error.message : error);
    return { allowed: false, error: LOOKUP_FAILED_ERROR };
  }

  const viewDecision = assertRunsheetViewAccess(session);
  if (!viewDecision.allowed) {
    return { allowed: false, error: viewDecision.error ?? 'You do not have access to runsheets.' };
  }

  const actor = extractActorFromSession(session);
  if (!actor) {
    return { allowed: false, error: INVALID_ACTOR_ERROR };
  }

  try {
    const [lookup, growSchedules] = (await Promise.all([
      resolveRunsheetChannelName(channelId, options.cachedChannelName),
      hasGrowRole(session) ? fetchGrowSchedules({ noCache: !options.cachedGrowSchedules }) : Promise.resolve<GrowSchedule[]>([]),
    ])) as [ChannelLookup, GrowSchedule[]];

    if (lookup.status !== 'found') {
      console.warn('[v3-store-access] view denied as not found', { channelId, reason: lookup.status });
      return { allowed: false, error: NOT_FOUND_ERROR, notFound: true };
    }

    let canView =
      canViewRunsheetChannel(session, lookup.name, [], { channelGuid: lookup.guid }) ||
      (hasGrowRole(session) && canViewRunsheetChannel(session, lookup.name, growSchedules));

    // Fallback for Global channels created outside createGlobalRunsheet (random Rock Guid):
    // match by title against live Global schedules (category 644 subtree) for rostered volunteers.
    if (!canView && isGlobalRunsheetTitle(lookup.name) && globalRosteredOccurrences(session).length > 0) {
      const globalSchedules = await fetchGlobalSchedules({ noCache: !options.cachedGrowSchedules });
      canView = canViewRunsheetChannel(session, lookup.name, [], {
        channelGuid: lookup.guid,
        globalSchedules,
      });
    }

    if (!canView) {
      console.warn('[v3-store-access] view denied as not found', {
        channelId,
        reason: 'outside-view-scope',
      });
      return { allowed: false, error: NOT_FOUND_ERROR, notFound: true };
    }

    const canEdit =
      canUserEditRunsheet(session) &&
      (canEditRunsheetChannel(session, lookup.name, []) ||
        (hasGrowRole(session) && canEditRunsheetChannel(session, lookup.name, growSchedules)));

    return {
      allowed: true,
      session,
      actor,
      channelName: lookup.name,
      canEdit,
    };
  } catch (error) {
    console.warn(
      '[v3-store-access] view access lookup failed',
      error instanceof Error ? error.message : error,
    );
    return { allowed: false, error: LOOKUP_FAILED_ERROR };
  }
}

/**
 * Verifies the caller is authenticated and has edit access to the specific runsheet channel,
 * delegating directly to the existing `assertRunsheetEditAccess` gate.
 */
export async function requireV3ChannelEditAccess(channelId: number): Promise<V3ChannelAccessResult> {
  if (!isValidChannelId(channelId)) {
    return { allowed: false, error: INVALID_CHANNEL_ERROR };
  }

  let session: ResolvedSession;
  try {
    session = await getRockSession();
  } catch (error) {
    // Signed out: a plain refusal the save screen can show. Anything else keeps the old wording.
    return { allowed: false, error: isSignedOutError(error) ? SIGNED_OUT_SAVE_MESSAGE : AUTH_REQUIRED_ERROR };
  }

  const editDecision = await assertRunsheetEditAccess(session, channelId);
  if (!editDecision.allowed) {
    return {
      allowed: false,
      error: editDecision.error ?? 'Unauthorized: Only runsheet editors can perform this action.',
      notFound: editDecision.notFound,
      ...(editDecision.lookupFailed ? { lookupFailed: true as const } : {}),
    };
  }

  const actor = extractActorFromSession(session);
  if (!actor) {
    return { allowed: false, error: INVALID_ACTOR_ERROR };
  }

  return {
    allowed: true,
    session,
    actor,
    channelName: editDecision.channelName ?? '',
    canEdit: true,
  };
}
