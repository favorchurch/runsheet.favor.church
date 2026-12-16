import type { ReactNode } from 'react';
import { ReactQueryProvider } from '@/components/providers/ReactQueryProvider';

/** Only the classic editor reads through react-query, so only its route ships and mounts the client. */
export default function CreateLayout({ children }: { children: ReactNode }) {
  // The root is header green on phones (globals.css), so the classic editor paints its own light page.
  return (
    <ReactQueryProvider>
      <div className="min-h-dvh bg-slate-50">{children}</div>
    </ReactQueryProvider>
  );
}
