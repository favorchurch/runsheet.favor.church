'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { RunsheetTableEditor } from '@/components/runsheet/RunsheetTableEditor';
import type { RunsheetDetails } from '@/types/Runsheet';

/** The Classic editor asks Rock for the roster on mount; a fixture calls no server action. */
function quietClient(): QueryClient {
  const client = new QueryClient();
  const defaults = client.defaultQueryObserverOptions.bind(client);
  client.defaultQueryObserverOptions = ((options) => ({
    ...defaults(options),
    enabled: false,
  })) as typeof client.defaultQueryObserverOptions;
  return client;
}

/**
 * A Classic screen on the page itself, outside the gallery's .v3 root: its styles are not Classic's, and
 * its overflow-x: clip would hide sideways page scroll.
 */
export function ClassicFrame({ children }: { children: React.ReactNode }) {
  const [body, setBody] = useState<HTMLElement | null>(null);
  useEffect(() => setBody(document.body), []);
  if (!body) return null;
  return createPortal(
    <>
      <style>{'body > .v3 { display: none; }'}</style>
      <div data-testid="classic-fixture" className="min-h-screen bg-slate-50 p-2 sm:p-3">
        {children}
      </div>
    </>,
    body,
  );
}

/** The Classic editor over made-up rows, as the Classic page frames it. */
export function ClassicScreen({ details }: { details: RunsheetDetails }) {
  const [client] = useState(quietClient);
  return (
    <QueryClientProvider client={client}>
      <ClassicFrame>
        <RunsheetTableEditor
          channelId={details.channelId}
          channelName={details.name}
          columns={details.columns}
          initialItems={details.items}
          initialStartTime={details.startTime}
          initialSubtitle={details.subtitle}
        />
      </ClassicFrame>
    </QueryClientProvider>
  );
}
