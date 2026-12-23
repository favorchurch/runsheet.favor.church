'use client';

import { useCallback, useState } from 'react';

/**
 * A profile photo over the initials it sits in, filling the circle inside its border. It shows only
 * once it has loaded: until then the initials show, and a failed picture is taken out, so no
 * broken-image icon or alt text ever shows. The picture is decorative; the control or avatar that
 * holds it carries the person's name.
 */
export function AvatarPhoto({ src, lazy = false }: { src: string; lazy?: boolean }) {
  // A new address is a new picture, so it starts pending rather than inheriting the last state.
  return <PhotoImage key={src} src={src} lazy={lazy} />;
}

function PhotoImage({ src, lazy }: { src: string; lazy: boolean }) {
  const [state, setState] = useState<'pending' | 'loaded' | 'failed'>('pending');
  // A picture that settled before React attached its handlers (during hydration) raises no event for
  // them, so the element's own state is read once, when it mounts.
  const settle = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete) setState(img.naturalWidth > 0 ? 'loaded' : 'failed');
  }, []);
  if (state === 'failed') return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a same-origin route that answers 404 when there is no picture
    <img
      ref={settle}
      className="v3-photo"
      // Before src: a browser that reads the attributes in order must not start the request first.
      loading={lazy ? 'lazy' : undefined}
      src={src}
      alt=""
      data-state={state}
      onLoad={() => setState('loaded')}
      onError={() => setState('failed')}
    />
  );
}
