import { cx } from '@/v3/ui';
import type { FilterChip } from './index';
import { toneOf } from './tone';

/** The filter word a row is found by, in the colour of its button. Part of the row's text: it is no control of its own. */
export function FilterPill({ chip }: { chip: FilterChip | null | undefined }) {
  return chip ? <span className={cx('v3-pill', `v3-tone-${toneOf(chip.key)}`)}>{chip.label}</span> : null;
}
