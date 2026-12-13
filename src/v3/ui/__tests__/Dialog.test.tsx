/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Button } from '../Button';
import { Dialog } from '../Dialog';

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  const close = () => {
    onClose?.();
    setOpen(false);
  };
  return (
    <>
      <button type="button">Before</button>
      <Button onClick={() => setOpen(true)}>Delete activity</Button>
      <Dialog
        open={open}
        onClose={close}
        title="Delete activity"
        footer={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button variant="danger">Delete</Button>
          </>
        }
      >
        <label>
          Reason
          <input />
        </label>
      </Dialog>
    </>
  );
}

function openDialog() {
  const opener = screen.getByRole('button', { name: 'Delete activity' });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe('Dialog focus management', () => {
  it('moves focus into the dialog on open, to the first control after Close', () => {
    render(<Harness />);
    openDialog();
    const dialog = screen.getByRole('dialog', { name: 'Delete activity' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveFocus();
  });

  it('keeps Tab inside: Tab on the last control wraps to Close, Shift+Tab on Close wraps to the last', () => {
    render(<Harness />);
    openDialog();
    const close = screen.getByRole('button', { name: 'Close' });
    const last = screen.getByRole('button', { name: 'Delete' });

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('pulls focus back inside when Tab is pressed while focus has escaped', () => {
    render(<Harness />);
    openDialog();
    const outside = screen.getByRole('button', { name: 'Before' });
    outside.focus();
    fireEvent.keyDown(outside, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });

  it('leaves Tab alone between middle controls', () => {
    render(<Harness />);
    openDialog();
    const input = screen.getByRole('textbox', { name: 'Reason' });
    input.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('closes on Escape and returns focus to the opener', () => {
    const onClose = jest.fn();
    render(<Harness onClose={onClose} />);
    const opener = openDialog();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Reason' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('returns focus to the opener after Close and after a footer action', () => {
    render(<Harness />);
    let opener = openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(opener).toHaveFocus();

    opener = openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('stops listening for Escape once closed', () => {
    const onClose = jest.fn();
    render(<Harness onClose={onClose} />);
    openDialog();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
