/**
 * Checks that Rock's answer for one content channel is not another channel. An
 * empty answer and one without an `Id` are left to the caller. A read that asks
 * for chosen fields must name `Id` among them.
 */
export function assertAskedChannel(channel: unknown, channelId: number): void {
  if (channel && typeof channel === 'object' && 'Id' in channel && channel.Id !== channelId) {
    throw new Error(`Invalid Rock response: /ContentChannels/${channelId}`);
  }
}

/**
 * Checks that Rock's answer for one content channel is a channel, and the one
 * that was asked for. An answer without an `Id` is accepted; one with another
 * `Id` is an error, like a failed request.
 */
export function assertChannelAnswer(channel: unknown, channelId: number): void {
  const answer = channel as { ContentChannelTypeId?: unknown } | null;
  if (!answer || typeof answer !== 'object' || Array.isArray(answer) ||
      typeof answer.ContentChannelTypeId !== 'number' || !Number.isFinite(answer.ContentChannelTypeId)) {
    throw new Error(`Invalid Rock response: /ContentChannels/${channelId}`);
  }
  assertAskedChannel(answer, channelId);
}
