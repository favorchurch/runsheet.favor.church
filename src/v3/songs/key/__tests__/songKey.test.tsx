/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { isStoredSongKeys } from '@/lib/v3/songs/serviceKey';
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

  it('N2: turns every key titleKeys accepts outside the 28 into the same pitch in keyEditWrites (passes isStoredSongKeys)', () => {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
    const accidentals = ['', '#', 'b'] as const;
    const qualities = ['', 'm'] as const;
    const expected: Record<string, string> = {
      Cb: 'B',
      'D#': 'Eb',
      'E#': 'F',
      Fb: 'E',
      'G#': 'Ab',
      'A#': 'Bb',
      'B#': 'C',
      Cbm: 'Bm',
      Dbm: 'C#m',
      'E#m': 'Fm',
      Fbm: 'Em',
      Gbm: 'F#m',
      'A#m': 'Bbm',
      'B#m': 'Cm',
    };
    const allKeys: string[] = [];
    for (const letter of letters) {
      for (const acc of accidentals) {
        for (const q of qualities) {
          allKeys.push(`${letter}${acc}${q}`);
        }
      }
    }
    expect(allKeys).toHaveLength(42);
    for (const key of allKeys) {
      const titleText = `Test Song (${key})`;
      const writes = keyEditWrites({ title: `<p>${titleText}</p>`, titleText, songKeys: undefined }, `${key}-C`);
      const storedKey = writes.find(([field]) => field === 'SONGKEYS')?.[1];
      expect(storedKey).toBe(`${expected[key] ?? key}-C`);
      expect(isStoredSongKeys(storedKey!)).toBe(true);
    }
  });
});

describe('KeyPicker', () => {
  it('shows only one button on the line with no chips or inline Add another key', () => {
    const { container } = render(
      <KeyPicker
        songKeys="Bb-B-C-D"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={jest.fn()}
      />,
    );

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName('Change key Bb-B-C-D for Paper Lantern Road');
    expect(buttons[0]).toHaveTextContent('Bb-B-C-D');
    expect(container.textContent).toBe('Bb-B-C-D');
    expect(screen.queryByRole('button', { name: /Add another key/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove key/ })).not.toBeInTheDocument();
  });

  it('opens the R1 key list with Original key muted, hides the order row for 0/1 keys, picks in one tap, adds in dialog, and clears', () => {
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
    expect(within(dialog).queryByRole('group', { name: 'Keys in order' })).not.toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb for Paper Lantern Road' }));
    const oneKeyDialog = screen.getByRole('dialog', { name: 'Key for this service' });
    expect(within(oneKeyDialog).queryByRole('group', { name: 'Keys in order' })).not.toBeInTheDocument();
    fireEvent.click(within(oneKeyDialog).getByRole('button', { name: 'Add another key' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Add another key' })).getByRole('button', { name: 'B' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-B');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <KeyPicker
        songKeys="Bb-B"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add another key' }));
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

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('K5: selects and changes the second key (Bb-B-C to Bb-E-C), removes the middle key keeping dialog open and focus inside', () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <KeyPicker
        songKeys="Bb-B-C"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    const dialog = screen.getByRole('dialog', { name: 'Key for this service' });
    const row = within(dialog).getByRole('group', { name: 'Keys in order' });
    const keyButtons = within(row).getAllByRole('button').filter((b) => b.classList.contains('v3-sk-seq-key'));
    expect(keyButtons.map((b) => b.textContent)).toEqual(['Bb', 'B', 'C']);
    expect(keyButtons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(keyButtons[1]).toHaveAttribute('aria-pressed', 'false');
    expect(within(row).queryByRole('button', { name: /Remove key Bb/ })).not.toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Remove key B for Paper Lantern Road' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Remove key C for Paper Lantern Road' })).toBeInTheDocument();

    // Choose the second key (B) and change it to E -> Bb-E-C.
    fireEvent.click(keyButtons[1]);
    expect(keyButtons[0]).toHaveAttribute('aria-pressed', 'false');
    expect(keyButtons[1]).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'E' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-E-C');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Reopen and remove the middle key (B): dialog stays open and focus stays inside it.
    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Paper Lantern Road' }));
    const reopenDialog = screen.getByRole('dialog', { name: 'Key for this service' });
    fireEvent.click(within(reopenDialog).getByRole('button', { name: 'Remove key B for Paper Lantern Road' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-C');

    rerender(
      <KeyPicker
        songKeys="Bb-C"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Key for this service' })).toBeInTheDocument();
    expect(reopenDialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toHaveTextContent('C');

    // Removing the last extra key (C from Bb-C) leaves 1 key, hides the row, keeps dialog open, and keeps focus inside.
    fireEvent.click(within(reopenDialog).getByRole('button', { name: 'Remove key C for Paper Lantern Road' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb');

    rerender(
      <KeyPicker
        songKeys="Bb"
        activityTitle="Evening Worship"
        originalKey="Ab"
        songTitle="Paper Lantern Road"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Key for this service' })).toBeInTheDocument();
    expect(within(reopenDialog).queryByRole('group', { name: 'Keys in order' })).not.toBeInTheDocument();
    expect(reopenDialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toHaveTextContent('Bb');
  });

  it('K5: adjusts the edited index when a key before it is removed', () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <KeyPicker songKeys="Bb-B-C" activityTitle="Evening Worship" songTitle="Song" onChange={onChange} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Change key Bb-B-C for Song' }));
    const dialog = screen.getByRole('dialog', { name: 'Key for this service' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Key 3 of 3: C for Song' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove key B for Song' }));
    rerender(<KeyPicker songKeys="Bb-C" activityTitle="Evening Worship" songTitle="Song" onChange={onChange} />);

    // C is now at index 1; picking F replaces C rather than appending.
    fireEvent.click(within(dialog).getByRole('button', { name: 'F' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-F');
  });

  it('N2: KeyPicker normalizes an out-of-list title key (A#-C) only when editing', () => {
    const onChange = jest.fn();
    render(<KeyPicker songKeys={undefined} activityTitle="Song (A#-C)" songTitle="Song" onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: 'Change key A#-C for Song' });
    expect(trigger).toHaveTextContent('A#-C');

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Key for this service' });
    expect(within(dialog).getByRole('button', { name: 'Key 1 of 2: Bb for Song' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Key 2 of 2: C for Song' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'D' }));
    expect(onChange).toHaveBeenLastCalledWith('Bb-D');
    expect(isStoredSongKeys('Bb-D')).toBe(true);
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

  it('G6: keeps Tab and Shift+Tab inside the open key list so Escape still closes it', () => {
    render(
      <>
        <button type="button">Outside before</button>
        <KeyPicker songKeys="D" activityTitle="Song" onChange={jest.fn()} />
        <button type="button">Outside after</button>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Change key D' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog');
    const buttons = within(dialog).getAllByRole('button');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();

    fireEvent.keyDown(last, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('H4: dialog is focusable (tabIndex -1) so Escape and Tab still work after clicking its heading', () => {
    render(<KeyPicker songKeys="D" activityTitle="Song" onChange={jest.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Change key D' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('tabindex', '-1');

    const heading = within(dialog).getByRole('heading', { name: 'Key for this service' });
    fireEvent.mouseDown(heading);
    dialog.focus();
    expect(dialog).toHaveFocus();

    const buttons = within(dialog).getAllByRole('button');
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(buttons[0]).toHaveFocus();

    dialog.focus();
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
});

describe('OtherServiceKeyOffer', () => {
  it('hides targets that already match the current key', () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: 'Bb' };
    render(<OtherServiceKeyOffer targets={[target]} keys="Bb" onApply={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /Also set for/ })).not.toBeInTheDocument();
  });

  it('F3: names the other service current key ("Also set for 4PM, now D") when non-empty and omits it when empty', () => {
    const withKey = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: 'D' };
    const { rerender } = render(<OtherServiceKeyOffer targets={[withKey]} keys="Bb" onApply={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Also set for 4PM, now D' })).toBeInTheDocument();

    const empty = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: '' };
    rerender(<OtherServiceKeyOffer targets={[empty]} keys="Bb" onApply={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Also set for 4PM' })).toBeInTheDocument();
  });

  it('F5: Bb -> also -> C -> also -> back to Bb offers the button again instead of showing Set for 4PM', async () => {
    let remote = '';
    const onApply = jest.fn(async (_t: { channelId: number }, k: string) => {
      remote = k;
      return { ok: true as const };
    });
    const makeTarget = () => ({ channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: remote });

    const { rerender } = render(<OtherServiceKeyOffer targets={[makeTarget()]} keys="Bb" onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM'));
    rerender(<OtherServiceKeyOffer targets={[makeTarget()]} keys="Bb" onApply={onApply} />);
    expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM');

    rerender(<OtherServiceKeyOffer targets={[makeTarget()]} keys="C" onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM, now Bb' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM'));
    rerender(<OtherServiceKeyOffer targets={[makeTarget()]} keys="C" onApply={onApply} />);
    expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM');

    // Back to Bb while 4PM holds C: must offer the button again (NOT "Set for 4PM").
    rerender(<OtherServiceKeyOffer targets={[makeTarget()]} keys="Bb" onApply={onApply} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Also set for 4PM, now C' })).toBeInTheDocument();
  });

  it('R3: button stays disabled while saving even when key changes, and shows the error after the save fails', async () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: 'G' };
    let resolveFirst!: (r: { ok: true } | { ok: false; error: string }) => void;
    const onApply = jest.fn(
      () =>
        new Promise<{ ok: true } | { ok: false; error: string }>((res) => {
          resolveFirst = res;
        }),
    );
    const { rerender } = render(<OtherServiceKeyOffer targets={[target]} keys="Bb" onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM, now G' }));
    expect(screen.getByRole('button', { name: /Setting for 4PM/ })).toBeDisabled();

    // Key changes here while save for 4PM is in flight: button stays disabled.
    rerender(<OtherServiceKeyOffer targets={[target]} keys="C" onApply={onApply} />);
    expect(screen.getByRole('button', { name: /Setting for 4PM/ })).toBeDisabled();

    resolveFirst({ ok: false, error: 'Timed out.' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Also set for 4PM, now G' })).not.toBeDisabled());
  });

  it('R5: compares keys by pitch so A# in 4PM and Bb here shows no offer', () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: 'A#' };
    render(<OtherServiceKeyOffer targets={[target]} keys="Bb" onApply={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /Also set for/ })).not.toBeInTheDocument();
  });

  it('does nothing without a tap, applies on tap, and reports failures', async () => {
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 55, currentKeys: 'G' };
    const onApply = jest.fn(async () => ({ ok: false as const, error: 'Locked in 4PM.' }));
    render(<OtherServiceKeyOffer targets={[target]} keys="Bb" onApply={onApply} />);

    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM, now G' }));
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
