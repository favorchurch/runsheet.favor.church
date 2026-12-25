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

interface ClassicScreenProps {
  details: RunsheetDetails;
  /** The Classic editor, or a wrapper of it such as the one with the service diff. */
  editor?: React.ComponentType<React.ComponentProps<typeof RunsheetTableEditor>>;
  /** Printed above the editor: what a screen did to it that a picture cannot show. */
  note?: React.ReactNode;
}

/** The Classic editor over made-up rows, as the Classic page frames it. */
export function ClassicScreen({ details, editor: Editor = RunsheetTableEditor, note }: ClassicScreenProps) {
  const [client] = useState(quietClient);
  return (
    <QueryClientProvider client={client}>
      <ClassicFrame>
        {note}
        <Editor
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
