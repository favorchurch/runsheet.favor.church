import { VisuallyHidden } from './VisuallyHidden';

/**
 * The one way a value with nothing in it is written (#362): a muted dash, with what it stands for
 * kept for screen readers ("None", "0 min"). Timeline, Bulk edit and Compare all use it.
 */
export function EmptyValue({ label = 'Empty' }: { label?: string }) {
  return (
    <>
      <span className="v3-muted" aria-hidden="true">–</span>
      <VisuallyHidden>{label}</VisuallyHidden>
    </>
  );
}
