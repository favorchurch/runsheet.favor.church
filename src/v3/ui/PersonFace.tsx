import { AvatarPhoto } from './AvatarPhoto';
import { cx } from './cx';

/**
 * The small picture beside a person's name (issue 453). Hidden from screen readers, and the initials
 * are drawn by CSS, so the name stays the only text. The photo loads near the screen, over the
 * initials; with none, or one that fails, the initials stay. Its size never changes.
 */
export function PersonFace({ initials, src }: { initials: string; src?: string }) {
  return (
    <span className={cx('v3-face', src && 'v3-photo-host')} aria-hidden="true" data-initials={initials}>
      {src ? <AvatarPhoto src={src} lazy /> : null}
    </span>
  );
}
