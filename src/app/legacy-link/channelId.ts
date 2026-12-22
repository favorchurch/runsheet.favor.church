/** Rock ids are Postgres int4 columns, so a channel id is a positive int4 with no leading zero. */
const PG_INT4_MAX = 2_147_483_647;
const CHANNEL_ID = /^[1-9]\d{0,9}$/;

/** The one channel-id rule, shared by the legacy link page and the middleware rewrite. */
export function isChannelId(value: string): boolean {
  return CHANNEL_ID.test(value) && Number(value) <= PG_INT4_MAX;
}
