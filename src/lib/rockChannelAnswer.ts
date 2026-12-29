/**
 * Checks that Rock's answer for one content channel is a channel, and the one
 * that was asked for. An answer without an `Id` is accepted; one with another
 * `Id` is an error, like a failed request.
 */
export function assertChannelAnswer(channel: unknown, channelId: number): void {
  const answer = channel as { Id?: unknown; ContentChannelTypeId?: unknown } | null;
  if (!answer || typeof answer !== 'object' || Array.isArray(answer) ||
      typeof answer.ContentChannelTypeId !== 'number' || !Number.isFinite(answer.ContentChannelTypeId) ||
      ('Id' in answer && answer.Id !== channelId)) {
    throw new Error(`Invalid Rock response: /ContentChannels/${channelId}`);
  }
}
