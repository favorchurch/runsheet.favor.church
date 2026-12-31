/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { saveEditor } from '../__fixtures__/sharedHistory';

/** An editor that comes on screen a little after the press that asked for it, as on a busy machine (issue 578). */
function LateEditor({ onSave }: { onSave: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOpen(true), 150);
    return () => clearTimeout(timer);
  }, []);
  if (!open) return null;
  return (
    <section aria-label="Edit activity">
      <button type="button" onClick={() => { onSave(); setOpen(false); }}>
        Save
      </button>
    </section>
  );
}

it('saveEditor waits for an editor that opens late, presses Save once and sees it close', async () => {
  const onSave = jest.fn();
  render(<LateEditor onSave={onSave} />);
  expect(screen.queryByRole('region')).toBeNull();
  await saveEditor();
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('region')).toBeNull();
});
