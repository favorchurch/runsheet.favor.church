import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readSupabaseEnv } from '@/constants/server';
import { resolveSupabasePrefix } from '@/lib/eventSuggestions';

export type SupabaseServerClient =
  | { ok: true; client: SupabaseClient; prefix: string }
  | { ok: false; reason: 'missing-env' | 'invalid-prefix' };

/**
 * Service-role Supabase client for server actions only. It bypasses RLS, so
 * it must never reach a client bundle (`server-only` enforces that) and
 * callers must authorize every request themselves. Returns a reason instead
 * of throwing when the store is not configured.
 */
export function getSupabaseServerClient(): SupabaseServerClient {
  const env = readSupabaseEnv();
  if (!env.url || !env.serviceRoleKey || !env.prefix.trim()) return { ok: false, reason: 'missing-env' };

  const prefix = resolveSupabasePrefix(env.prefix);
  if (!prefix) return { ok: false, reason: 'invalid-prefix' };

  const client = createClient(env.url, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return { ok: true, client, prefix };
}
