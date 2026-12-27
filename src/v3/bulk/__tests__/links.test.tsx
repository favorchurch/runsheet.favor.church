/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { embedCellUrl } from '@/lib/richText';
import { RichTextEditor } from '@/v3/editor/RichTextEditor';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { LINK_HINT, LINK_PLACEHOLDER, linkSiteName, parseCellLink, safeLinkHref } from '../links/linkModel';
import { Harness, barText, clearMedia, draftSend, pressSave, sentCells } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

beforeEach(() => {
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe('cell link model (issue 351 R3)', () => {
  it('parses valid web links, normalises bare domains, percent-encodes quotes, and rejects malformed or unsafe input', () => {
    expect(parseCellLink('https://docs.example.org/cue-sheet')).toEqual({ url: 'https://docs.example.org/cue-sheet' });
    expect(parseCellLink('example.org/notes')).toEqual({ url: 'https://example.org/notes' });
    expect(parseCellLink('example.org:8080/cue')).toEqual({ url: 'https://example.org:8080/cue' });
    expect(parseCellLink('https://example.org/?q="test"')).toEqual({ url: 'https://example.org/?q=%22test%22' });
    expect(parseCellLink('mailto:team@example.org')).toEqual({ url: 'mailto:team@example.org' });
    expect(parseCellLink('mailto:a"b@example.org')).toEqual({ error: LINK_HINT });
    expect(parseCellLink('')).toEqual({ url: '' });
    expect(parseCellLink('mailto:')).toEqual({ error: LINK_HINT });
    expect(parseCellLink('.')).toEqual({ error: LINK_HINT });
    expect(parseCellLink('foo.')).toEqual({ error: LINK_HINT });
    expect(parseCellLink('not a link')).toEqual({ error: LINK_HINT });
    expect(parseCellLink('localhost')).toEqual({ error: LINK_HINT });
    expect(parseCellLink('javascript:alert(1)')).toEqual({ error: LINK_HINT });
  });

  it('extracts the site name without www and filters unsafe href schemes', () => {
    expect(linkSiteName('https://www.example.org/path/to/doc')).toBe('example.org');
    expect(linkSiteName('https://docs.example.org/cue-sheet')).toBe('docs.example.org');
    expect(linkSiteName('example.org:8080/cue')).toBe('example.org');
    expect(linkSiteName('mailto:team@example.org?subject=Runsheet')).toBe('team@example.org');
    expect(safeLinkHref('https://example.org')).toBe('https://example.org/');
    expect(safeLinkHref('example.org:8080/cue')).toBe('https://example.org:8080/cue');
    expect(safeLinkHref('mailto:')).toBeNull();
    expect(safeLinkHref('javascript:alert(1)')).toBeNull();
  });
});

describe('Bulk edit cell links (issue 351 R3)', () => {
  it('attaches a link via the workspace bar button, validates bad input, shows a chip with remove while open, and keeps the cell closed when clicked', async () => {
    const send = draftSend();
    render(<Harness send={send} />);

    const cell = screen.getByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' }).closest('td')!;
    fireEvent.doubleClick(cell);
    await waitFor(() => expect(cell.querySelector('.ProseMirror')).toBeInTheDocument());

    const attachBtn = screen.getByRole('button', { name: 'Attach link' });
    fireEvent.click(attachBtn);

    const input = screen.getByPlaceholderText(LINK_PLACEHOLDER);
    fireEvent.change(input, { target: { value: 'not a link' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(cell).getByRole('alert')).toHaveTextContent(LINK_HINT);

    fireEvent.change(input, { target: { value: 'https://docs.example.org/cue-sheet' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const chip = await within(cell).findByRole('link', { name: 'Open docs.example.org' });
    expect(chip).toHaveTextContent('docs.example.org');
    expect(chip).toHaveAttribute('href', 'https://docs.example.org/cue-sheet');
    expect(chip).toHaveAttribute('target', '_blank');
    expect(chip).toHaveAttribute('rel', 'noopener noreferrer');
    // Remove button shows while the cell is open.
    expect(within(cell).getByRole('button', { name: 'Remove link' })).toBeInTheDocument();
    // Text content was preserved and the embedded link joined the draft.
    expect(cell.querySelector('.ProseMirror')).toHaveTextContent('Final checks. Hosts to stations.');
    expect(barText()).toBe('1 change not saved');
    expect(send).not.toHaveBeenCalled();

    // Close the cell, keeping it (Escape would drop it): remove button hides, and clicking the chip does not open the editor.
    fireEvent.keyDown(cell.querySelector('.ProseMirror')!, { key: 'Enter' });
    await waitFor(() => expect(cell.querySelector('.ProseMirror')).not.toBeInTheDocument());
    expect(within(cell).queryByRole('button', { name: 'Remove link' })).not.toBeInTheDocument();

    const closedChip = within(cell).getByRole('link', { name: 'Open docs.example.org' });
    fireEvent.click(closedChip);
    expect(cell).not.toHaveAttribute('data-editing');
    expect(cell.querySelector('.ProseMirror')).not.toBeInTheDocument();

    await pressSave();
    expect(sentCells(send)).toEqual([
      expect.objectContaining({ field: 'DESCRIPTION', value: expect.stringContaining('data-cell-url="https://docs.example.org/cue-sheet"') }),
    ]);
  });

  it('removes an attached link while the cell is open and restores it on undo', async () => {
    const base = fixturePlan({ canEdit: true });
    const linked = {
      ...base,
      activities: base.activities.map((a, i) =>
        i === 2 ? { ...a, detail: embedCellUrl('<p>Final checks. Hosts to stations.</p>', 'https://example.org') } : a,
      ),
    };
    render(<Harness plan={linked} />);

    const cell = screen.getByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' }).closest('td')!;
    expect(within(cell).getByRole('link', { name: 'Open example.org' })).toBeInTheDocument();

    fireEvent.doubleClick(cell);
    await waitFor(() => expect(cell.querySelector('.ProseMirror')).toBeInTheDocument());

    fireEvent.click(within(cell).getByRole('button', { name: 'Remove link' }));
    await waitFor(() => expect(within(cell).queryByRole('link', { name: 'Open example.org' })).not.toBeInTheDocument());

    // Close the cell, keeping the removal, and undo it.
    fireEvent.keyDown(cell.querySelector('.ProseMirror')!, { key: 'Enter' });
    await waitFor(() => expect(cell.querySelector('.ProseMirror')).not.toBeInTheDocument());
    expect(within(cell).queryByRole('link', { name: 'Open example.org' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(cell).getByRole('link', { name: 'Open example.org' })).toBeInTheDocument());
  });

  it('cancels the link field on Escape with no change and clears an existing link when submitted empty', async () => {
    const send = draftSend();
    const base = fixturePlan({ canEdit: true });
    const linked = {
      ...base,
      activities: base.activities.map((a, i) =>
        i === 2 ? { ...a, detail: embedCellUrl('<p>Final checks. Hosts to stations.</p>', 'https://example.org') } : a,
      ),
    };
    render(<Harness plan={linked} send={send} />);

    const cell = screen.getByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' }).closest('td')!;
    fireEvent.doubleClick(cell);
    await waitFor(() => expect(cell.querySelector('.ProseMirror')).toBeInTheDocument());

    // Open link field and press Escape: closes the field, keeps the cell open, changes nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Attach link' }));
    const input = screen.getByPlaceholderText(LINK_PLACEHOLDER);
    fireEvent.change(input, { target: { value: 'https://other.example.org' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByPlaceholderText(LINK_PLACEHOLDER)).not.toBeInTheDocument();
    expect(cell.querySelector('.ProseMirror')).toBeInTheDocument();
    expect(within(cell).getByRole('link', { name: 'Open example.org' })).toBeInTheDocument();
    expect(barText()).toBe('');

    // Open link field again and submit empty string: removes the existing link.
    fireEvent.click(screen.getByRole('button', { name: 'Attach link' }));
    const clearInput = screen.getByPlaceholderText(LINK_PLACEHOLDER);
    fireEvent.change(clearInput, { target: { value: '' } });
    fireEvent.keyDown(clearInput, { key: 'Enter' });
    await waitFor(() => expect(within(cell).queryByRole('link', { name: 'Open example.org' })).not.toBeInTheDocument());
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ field: 'DESCRIPTION', value: '<p>Final checks. Hosts to stations.</p>' })]);
  });

  it('closes the link field and moves to the next cell on Tab without leaving the previous cell stuck open', async () => {
    render(<Harness />);

    const detailCell = screen.getByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' }).closest('td')!;
    fireEvent.doubleClick(detailCell);
    await waitFor(() => expect(detailCell.querySelector('.ProseMirror')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Attach link' }));
    const input = screen.getByPlaceholderText(LINK_PLACEHOLDER);
    fireEvent.keyDown(input, { key: 'Tab' });

    await waitFor(() => expect(screen.queryByPlaceholderText(LINK_PLACEHOLDER)).not.toBeInTheDocument());
    expect(detailCell).not.toHaveAttribute('data-editing');
    const nextCell = detailCell.nextElementSibling as HTMLElement;
    expect(nextCell).toHaveAttribute('data-selected');
  });

  it('lets Tab leave the grid when the link field is open in the last cell of the last row', async () => {
    render(<Harness />);

    const rows = screen.getAllByRole('row');
    const lastRow = rows[rows.length - 1];
    const cells = within(lastRow).getAllByRole('cell');
    const lastCell = cells[cells.length - 1];
    fireEvent.doubleClick(lastCell);
    await waitFor(() => expect(lastCell.querySelector('.ProseMirror')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Attach link' }));
    const input = screen.getByPlaceholderText(LINK_PLACEHOLDER);
    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    input.dispatchEvent(tabEvent);

    expect(tabEvent.defaultPrevented).toBe(false);
    expect(screen.getByPlaceholderText(LINK_PLACEHOLDER)).toBeInTheDocument();
  });

  it('keeps RichTextEditor selection intact when only the embedded cell link changes', async () => {
    let editorRef: Editor | null = null;
    const html = '<p>Final checks.</p>';
    const onEditor = (ed: Editor | null) => {
      editorRef = ed;
    };
    const { rerender } = render(
      <RichTextEditor label="Detail" value={html} toolbar="none" onEditor={onEditor} onChange={jest.fn()} />,
    );
    await waitFor(() => expect(editorRef).not.toBeNull());
    editorRef!.commands.setTextSelection({ from: 2, to: 7 });
    expect(editorRef!.state.selection.from).toBe(2);
    expect(editorRef!.state.selection.to).toBe(7);

    rerender(
      <RichTextEditor label="Detail" value={embedCellUrl(html, 'https://example.org')} toolbar="none" onEditor={onEditor} onChange={jest.fn()} />,
    );
    expect(editorRef!.state.selection.from).toBe(2);
    expect(editorRef!.state.selection.to).toBe(7);

    rerender(
      <RichTextEditor
        label="Detail"
        value={embedCellUrl('<p>Updated text.</p>', 'https://example.org')}
        toolbar="none"
        onEditor={onEditor}
        onChange={jest.fn()}
      />,
    );
    expect(editorRef!.getText()).toBe('Updated text.');
  });
});
