'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button, Dialog, Note } from '@/v3/ui';
import { LOST_WORDS } from './words';

/**
 * Changes a person made while they could still edit this runsheet (issue 555): a quiet line, with a way to take the
 * text along and to remove them. There is no way to save them.
 */
export function LostChangesNote({ text, onDelete }: { text: string; onDelete: () => Promise<boolean> }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const areaId = useId();

  useEffect(() => {
    import('./styles').catch(() => undefined);
  }, []);
  useEffect(() => {
    if (copied === 'no') area.current?.select();
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };
  const remove = async () => {
    setAsking(false);
    setFailed(!(await onDelete()));
  };

  return (
    <div className="v3-lost">
      <Note>
        <p className="v3-lost-t">{LOST_WORDS.line}</p>
        <div className="v3-btns">
          <Button onClick={copy}>{copied === 'yes' ? LOST_WORDS.copied : LOST_WORDS.copy}</Button>
          <Button variant="quiet" onClick={() => setAsking(true)}>
            {LOST_WORDS.remove}
          </Button>
        </div>
        {copied === 'no' ? (
          <>
            <label htmlFor={areaId}>{LOST_WORDS.byHand}</label>
            <textarea id={areaId} ref={area} className="v3-inp v3-lost-text" readOnly rows={5} value={text} />
          </>
        ) : null}
        <span role="status" className={failed ? undefined : 'v3-vh'}>
          {failed ? LOST_WORDS.failed : copied === 'yes' ? LOST_WORDS.copied : ''}
        </span>
      </Note>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        initialFocusRef={cancelRef}
        title={LOST_WORDS.askTitle}
        footer={
          <>
            <Button ref={cancelRef} onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={remove}>
              {LOST_WORDS.remove}
            </Button>
          </>
        }
      >
        <p className="v3-dr-p">{LOST_WORDS.askBody}</p>
      </Dialog>
    </div>
  );
}
