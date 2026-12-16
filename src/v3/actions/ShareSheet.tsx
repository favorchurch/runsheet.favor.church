'use client';

import { LinkIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, LiveRegion, RunsheetIcon } from '@/v3/ui';
import { QrCode } from './QrCode';
import { displayShareUrl } from './shareLink';

const COPIED_MS = 2000;

/**
 * Share this runsheet (M38): the link, its QR code and a Copy link button. Anyone who opens the link
 * signs in first and sees only what their access allows, so the link itself carries no access.
 */
export function ShareSheet({ url, onClose }: { url: string; onClose: () => void }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  const heading = useRef<HTMLSpanElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
      timer.current = window.setTimeout(() => setStatus('idle'), COPIED_MS);
    } catch {
      setStatus('failed');
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      initialFocusRef={heading}
      title={
        <span ref={heading} tabIndex={-1}>
          Share this runsheet
        </span>
      }
    >
      <p className="v3-muted">Anyone who opens the link signs in first and sees only what their access allows.</p>
      <div className="v3-act-share-body">
        <div className="v3-act-qr-wrap">
          <QrCode text={url} label="QR code for this runsheet link" className="v3-act-qr" />
          <span className="v3-act-qr-logo">
            <RunsheetIcon decorative />
          </span>
        </div>
        <div>
          <div className="v3-act-small v3-muted">Link</div>
          <div className="v3-act-link">{displayShareUrl(url)}</div>
          <Button className="v3-act-copy" icon={<LinkIcon aria-hidden="true" className="v3-ic" />} onClick={() => void copy()}>
            {status === 'copied' ? 'Link copied' : 'Copy link'}
          </Button>
          {status === 'failed' ? <p className="v3-act-small v3-muted">Copying was blocked. Select the link and copy it.</p> : null}
        </div>
      </div>
      <LiveRegion>{status === 'copied' ? 'Link copied.' : ''}</LiveRegion>
    </Dialog>
  );
}
