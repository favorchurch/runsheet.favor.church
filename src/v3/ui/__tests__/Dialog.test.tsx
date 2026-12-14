/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { Button } from '../Button';
import { Dialog, type DialogProps } from '../Dialog';
import { Menu } from '../Menu';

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

function Controlled({
  children,
  label = 'Open',
  ...props
}: Partial<DialogProps> & { children?: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{label}</Button>
      <Dialog title={label} {...props} open={open} onClose={() => setOpen(false)}>
        {children}
      </Dialog>
    </>
  );
}

describe('Dialog layering and options', () => {
  it('Escape inside an open Menu closes only the menu, then a second Escape closes the dialog', () => {
    render(
      <Controlled label="Edit activity">
        <Menu label="More actions" trigger="More" items={[{ id: 'dup', label: 'Duplicate' }]} />
      </Controlled>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit activity' }));
    const trigger = screen.getByRole('button', { name: 'More actions' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Duplicate' }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit activity' })).toBeInTheDocument();
    expect(trigger).toHaveFocus();

    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Escape in a nested dialog closes only the inner one and returns focus to its opener', () => {
    render(
      <Controlled label="Outer">
        <Controlled label="Inner">
          <input aria-label="Reason" />
        </Controlled>
      </Controlled>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Outer' }));
    const innerOpener = screen.getByRole('button', { name: 'Inner' });
    innerOpener.focus();
    fireEvent.click(innerOpener);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Reason' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Inner' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Outer' })).toBeInTheDocument();
    expect(innerOpener).toHaveFocus();
  });

  it('Tab trap skips tabindex=-1 and hidden controls when finding the last control', () => {
    render(
      <Controlled label="Trap">
        <button type="button">Real last</button>
        <button type="button" tabIndex={-1}>
          Roving item
        </button>
        <button type="button" style={{ display: 'none' }}>
          Hidden
        </button>
        <span aria-hidden="true">
          <button type="button">Decorative</button>
        </span>
      </Controlled>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Trap' }));
    const last = screen.getByRole('button', { name: 'Real last' });
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });

  function RefHarness({ closeOnScrim }: { closeOnScrim?: boolean }) {
    const [open, setOpen] = useState(false);
    const initial = useRef<HTMLInputElement>(null);
    const back = useRef<HTMLButtonElement>(null);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open</Button>
        <Button ref={back}>Return here</Button>
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title="Refs"
          initialFocusRef={initial}
          returnFocusRef={back}
          closeOnScrim={closeOnScrim}
        >
          <input aria-label="First" />
          <input aria-label="Second" ref={initial} />
        </Dialog>
      </>
    );
  }

  it('honours initialFocusRef and returnFocusRef', () => {
    render(<RefHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Return here' })).toHaveFocus();
  });

  it('closes on a scrim click unless closeOnScrim is false', () => {
    const { unmount } = render(<RefHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.click(document.querySelector('.v3-scrim') as Element);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();

    render(<RefHarness closeOnScrim={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.click(document.querySelector('.v3-scrim') as Element);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('nested dialogs that open in the same commit: the inner one owns focus and Escape', () => {
    function Both() {
      const [outer, setOuter] = useState(true);
      const [inner, setInner] = useState(true);
      return (
        <Dialog open={outer} onClose={() => setOuter(false)} title="Outer">
          <input aria-label="Outer field" />
          <Dialog open={inner} onClose={() => setInner(false)} title="Inner">
            <input aria-label="Inner field" />
          </Dialog>
        </Dialog>
      );
    }
    render(<Both />);
    expect(screen.getByRole('textbox', { name: 'Inner field' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Inner' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Outer' })).toBeInTheDocument();
    // Focus stays inside the dialog that is still open.
    expect(screen.getByRole('dialog', { name: 'Outer' })).toContainElement(document.activeElement as HTMLElement);
  });
});
