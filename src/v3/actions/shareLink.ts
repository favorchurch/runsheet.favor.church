/**
 * The link people open to see a service. /123 is the short form the stamped design shows: the
 * legacy route redirects it to /services/123 after sign-in, so the link works for anyone who can
 * sign in and shows only what their access allows.
 */
export function serviceShareUrl(channelId: number, origin: string): string {
  if (!Number.isSafeInteger(channelId) || channelId <= 0) throw new RangeError('A service link needs a positive channel id.');
  return `${origin.replace(/\/+$/, '')}/${channelId}`;
}

/** "runsheet.favor.church/2291": the link without its scheme, as the Share sheet prints it. */
export function displayShareUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '');
}
