/** Pause every running animation on the given elements at a point in time. Returns how many it held. */
export function holdAnimationsAt(targets: Element[], ms: number, source: Pick<Document, 'getAnimations'> = document): number {
  const held = source.getAnimations().filter((animation) => {
    const target = (animation.effect as KeyframeEffect | null)?.target;
    return target != null && targets.includes(target);
  });
  for (const animation of held) {
    animation.pause();
    animation.currentTime = ms;
  }
  return held.length;
}
