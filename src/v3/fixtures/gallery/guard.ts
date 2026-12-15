/**
 * The V3 fixture gallery (/dev/v3/[render]) is a local design-review tool. It renders only when
 * V3_FIXTURE_GALLERY is exactly '1' and the process is neither a production build nor running on
 * Vercel (VERCEL or VERCEL_ENV set). Anything else gets notFound().
 */
export type GalleryEnv = Partial<Record<'V3_FIXTURE_GALLERY' | 'NODE_ENV' | 'VERCEL' | 'VERCEL_ENV', string>>;

export function isFixtureGalleryEnabled(env: GalleryEnv = process.env as GalleryEnv): boolean {
  if (env.V3_FIXTURE_GALLERY !== '1') return false;
  if (env.NODE_ENV === 'production') return false;
  if (env.VERCEL || env.VERCEL_ENV) return false;
  return true;
}
