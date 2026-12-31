/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { currentServiceKeys, keyEditWrites, KeyPicker, OtherServiceKeyOffer, stripTitleKey } from '../index';

describe('song key model', () => {
  it('reads stored SONGKEYS first and title only when none is stored (H2)', () => {
    expect(currentServiceKeys({ songKeys: 'Bb-B', titleText: 'Evening Worship (G)' })).toEqual({
      keys: ['Bb', 'B'],
      text: 'Bb-B',
      source: 'stored',
    });
    expect(currentServiceKeys({ songKeys: '', titleText: 'Evening Worship (G)' })).toEqual({
      keys: ['G'],
      text: 'G',
      source: 'title',
      note: '(G)',
    });
    expect(currentServiceKeys({ songKeys: ' - - ', titleText: 'Evening Worship (G)' })).toEqual({
      keys: ['G'],
      text: 'G',
      source: 'title',
      note: '(G)',
    });
    expect(currentServiceKeys({ titleText: 'Evening Worship' })).toEqual({
      keys: [],
      text: '',
      source: 'none',
    });
  });

  it('does not touch the title when a key is already stored', () => {
    expect(
      keyEditWrites(
        {
          title: '<p>River Song (G)</p>',
          titleText: 'River Song (G)',
          songKeys: 'Bb-B',
        },
        'D',
      ),
    ).toEqual([['SONGKEYS', 'D']]);
  });

  it('moves a title key out with removeKeyNote while keeping other notes', () => {
    expect(stripTitleKey('<p>River Song (Reprise) (E)</p>', 'River Song (Reprise) (E)')).toBe('<p>River Song (Reprise)</p>');
    expect(stripTitleKey('<p>Open Gate - Key C#</p>', 'Open Gate - Key C#')).toBe('<p>Open Gate</p>');

    const writes = keyEditWrites(
      {
        title: '<p>River Song (Reprise) (Bb-B)</p>',
        titleText: 'River Song (Reprise) (Bb-B)',
        songKeys: undefined,
      },
      'Bb-B',
    );
    expect(writes).toEqual([
      ['SONGKEYS', 'Bb-B'],
      ['ACTIVITYTITLE', '<p>River Song (Reprise)</p>'],
    ]);
  });
});

describe('KeyPicker', () => {
  it('opens the R1 key list with Original key muted, picks in one tap, adds/removes further keys, and clears', () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <KeyPicker
        songKeys={undefined}
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );

    const openBtn = screen.getByRole('button', { name: 'Set key for Paper Lantern Road' });
    fireEvent.click(openBtn);
    const dialog = screen.getByRole('dialog', { name: 'Key for this service' });
    expect(within(dialog).getByText('Original key Ab')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { pressed: false }).filter((b) => b.classList.contains('v3-sk-opt'))).toHaveLength(28);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Bb' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <KeyPicker
        songKeys="Bb"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add another key for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Add another key' })).getByRole('button', { name: 'B' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-B');

    rerender(
      <KeyPicker
        songKeys="Bb-B"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add another key for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Add another key' })).getByRole('button', { name: 'C' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-B-C');

    rerender(
      <KeyPicker
        songKeys="Bb-B-C"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove key B for Paper Lantern Road' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-C');

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('closes on Escape and returns focus to its trigger', () => {
    render(<KeyPicker songKeys="D" activityTitle="Song" onChange={jest.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Change key D' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
  it('closes when disabled flips true and blocks clicks while disabled', () => {
    const onChange = jest.fn();
    const { rerender } = render(<KeyPicker songKeys="D" activityTitle="Song" onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: 'Change key D' });
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    rerender(<KeyPicker songKeys="D" activityTitle="Song" disabled onChange={onChange} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toBeDisabled();
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('hides inline Add another key button in compact mode', () => {
    render(<KeyPicker songKeys="D" activityTitle="Song" compact onChange={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /Add another key/ })).not.toBeInTheDocument();
  });
});

describe('OtherServiceKeyOffer', () => {
  it('hides targets that already match the current key', () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: 'Bb' };
    render(<OtherServiceKeyOffer targets={[target]} keys="Bb" onApply={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /Also set for/ })).not.toBeInTheDocument();
  });

  it('does nothing without a tap, applies on tap, and reports failures', async () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: 'G' };
    const onApply = jest.fn(async () => ({ ok: false as const, error: 'Locked in 4PM.' }));
    render(<OtherServiceKeyOffer targets={[target]} keys="Bb" onApply={onApply} />);

    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Locked in 4PM.'));
    expect(onApply).toHaveBeenCalledWith(target, 'Bb');
  });

  it('shows an error alert when onApply rejects', async () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: '' };
    const onApply = jest.fn(async () => {
      throw new Error('Network down.');
    });
    render(<OtherServiceKeyOffer targets={[target]} keys="E" onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Network down.'));
  });

  it('shows confirmation and resets the offer when the key changes afterwards', async () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: '' };
    const onApply = jest.fn(async () => ({ ok: true as const }));
    const { rerender } = render(<OtherServiceKeyOffer targets={[target]} keys="E" onApply={onApply} />);

    fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM'));

    rerender(<OtherServiceKeyOffer targets={[target]} keys="F" onApply={onApply} />);
    expect(screen.getByRole('button', { name: 'Also set for 4PM' })).toBeInTheDocument();
  });
});
