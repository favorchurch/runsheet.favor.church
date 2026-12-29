import { isValidChannelId } from '@/server-actions/v3/internal/channelAccess';

/** Channel and activity ids are written as plain digits with no leading zero; the value is a Rock int4 id (1 to 2147483647). */
export const CHANNEL_ID = /^[1-9]\d{0,9}$/;

export function isChannelId(value: string): boolean {
  return CHANNEL_ID.test(value) && isValidChannelId(Number(value));
}
