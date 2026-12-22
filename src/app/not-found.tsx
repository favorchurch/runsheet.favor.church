import type { Metadata } from 'next';
import { NotFoundScreen } from '@/v3/recovery/StatusScreen';
import { V3Root } from '@/v3/shell/V3Root';
import { RestoreNotFoundLook } from '@/v3/recovery/RestoreNotFoundLook';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <V3Root>
      <RestoreNotFoundLook />
      <NotFoundScreen />
    </V3Root>
  );
}
