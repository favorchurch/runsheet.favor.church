/**
 * Test double for element.animate (jsdom has none): records every animation so a test can read the
 * keyframes and options a component asked for, and finish them on demand.
 */
export interface Played {
  el: Element;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  cancel: jest.Mock;
  finish(): void;
}

export function installAnimate() {
  const played: Played[] = [];
  const original = Element.prototype.animate;
  Element.prototype.animate = function animate(this: Element, keyframes: Keyframe[], options?: KeyframeAnimationOptions) {
    let finish: () => void = () => undefined;
    const cancel = jest.fn();
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    played.push({ el: this, keyframes, options: options ?? {}, cancel, finish });
    return { finished, cancel } as unknown as Animation;
  } as typeof Element.prototype.animate;
  return {
    played,
    restore() {
      Element.prototype.animate = original;
    },
    /** The animations played on elements matching a selector. */
    on(selector: string) {
      return played.filter((entry) => entry.el.matches(selector));
    },
    finishAll() {
      played.forEach((entry) => entry.finish());
    },
  };
}

/** Pretend the viewport is this wide for min-width media queries; the reduced-motion query reads reduced. */
export function setViewport(width: number, reduced = false) {
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const matches = query.includes('prefers-reduced-motion') ? reduced : min ? width >= Number(min[1]) : false;
    return { matches, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  }) as unknown as typeof window.matchMedia;
}

/** Set the mode MotionProvider would have marked the page with. */
export function setMotionMode(mode: 'expressive' | 'calm' | 'reduced' | undefined) {
  if (mode) document.documentElement.dataset.motion = mode;
  else delete document.documentElement.dataset.motion;
}
