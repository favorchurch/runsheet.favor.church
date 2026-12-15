import type { ReactNode } from 'react';
import { ReactQueryProvider } from '@/components/providers/ReactQueryProvider';

/** Only the classic editor reads through react-query, so only its route ships and mounts the client. */
export default function CreateLayout({ children }: { children: ReactNode }) {
  return <ReactQueryProvider>{children}</ReactQueryProvider>;
}
