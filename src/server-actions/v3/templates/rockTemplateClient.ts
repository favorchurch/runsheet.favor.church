import 'server-only';

import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import type { TemplateRock } from '@/lib/v3/templates/rock';

/**
 * The template store over the app's Rock fetch layer. Reads skip the cache:
 * default enforcement reads, then writes, and a stale list could leave two
 * defaults. Deletes treat 404 as already gone.
 */
export const rockTemplateClient: TemplateRock = {
  get: (path, params) => rockGet(path, params, true),
  post: (path, body, params) => rockPost(path, body, params),
  patch: (path, body) => rockPatch(path, body),
  delete: (path) => rockDelete(path, undefined, [404]),
};
