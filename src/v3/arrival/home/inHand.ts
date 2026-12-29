/** The answer of a read that is already in, or null while it is still under way. */
export function inHand<T>(read: Promise<T>): Promise<T | null> {
  return Promise.race([read, new Promise<null>((resolve) => setTimeout(resolve, 0, null))]);
}
