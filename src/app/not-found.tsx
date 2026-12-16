import type { Metadata } from 'next';
import { NotFoundScreen } from '@/v3/recovery/StatusScreen';
import { V3Root } from '@/v3/shell/V3Root';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <V3Root>
      <NotFoundScreen />
    </V3Root>
  );
}
