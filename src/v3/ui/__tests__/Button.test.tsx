/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { Button, IconButton } from '../Button';
import { AssignmentRow } from '../Rows';
import { TextField } from '../Field';

describe('Button states', () => {
  it('shows the reason next to a disabled button and links it', () => {
    render(
      <Button variant="primary" disabled disabledReason="Needs a connection">
        Accept
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Accept' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Needs a connection');
  });

  it('busy: shows the busy label, sets aria-busy and ignores clicks', () => {
    const onClick = jest.fn();
    render(
      <Button variant="primary" busy busyLabel="Creating in Rock" onClick={onClick}>
        Create runsheet
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Creating in Rock' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('busy submit buttons block form submission but stay focusable', () => {
    const onSubmit = jest.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" busy busyLabel="Saving">
          Save
        </Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Saving' });
    expect(button).toBeEnabled();
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('icon buttons carry an accessible name', () => {
    render(<IconButton label="Close" icon={<svg />} />);
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });
});

describe('Field error state', () => {
  it('marks the input invalid and describes it with the message', () => {
    render(<TextField label="Title" error="Enter a title." />);
    const input = screen.getByRole('textbox', { name: 'Title' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a title.');
  });
});

describe('AssignmentRow states', () => {
  it('offline: Accept and Decline are disabled with the reason', () => {
    render(
      <ul>
        <AssignmentRow date={null} title="Sunday" state="needsResponse" offlineReason="You are offline." />
      </ul>,
    );
    expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Accept' })).toHaveAccessibleDescription('You are offline.');
    expect(screen.getByRole('button', { name: 'Decline' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decline' })).toHaveAccessibleDescription('You are offline.');
  });

  it('sending locks both actions and never reads as confirmed', () => {
    const onAccept = jest.fn();
    render(
      <ul>
        <AssignmentRow date={null} title="Sunday" state="sending" onAccept={onAccept} />
      </ul>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sending to Rock' }));
    expect(onAccept).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeDisabled();
    expect(screen.queryByText('Confirmed')).not.toBeInTheDocument();
  });

  it('failed offers Try again', () => {
    const onRetry = jest.fn();
    render(
      <ul>
        <AssignmentRow date={null} title="Sunday" state="failed" onRetry={onRetry} />
      </ul>,
    );
    expect(screen.getByText('Response not sent')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
