/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { cleanup, act, fireEvent, render, screen } from '@testing-library/react';
import { DiscardedToast } from '../DiscardedToast';
import { DraftConflictNote, EditorFoot, FieldChanged, SaveFailedNote } from '../editorParts';
import { CellNote, RowTag, type RowTagProps } from '../marks';

describe('row and cell marks (issue 542)', () => {
  it.each<[RowTagProps, string, string]>([
    [{ kind: 'new' }, 'New', 'New'],
    [{ kind: 'moved', direction: 'up', places: 1 }, 'Moved up 1', 'Moved'],
    [{ kind: 'moved', direction: 'down', places: 2 }, 'Moved down 2', 'Moved'],
    [{ kind: 'draft' }, 'Draft not saved', 'Draft'],
    [{ kind: 'deleted', onRestore: () => undefined }, 'Deleted · Restore', 'Deleted'],
  ])('%o reads "%s" with its first word bold', (props, words, bold) => {
    const { container } = render(<RowTag {...props} />);
    expect(container.textContent).toBe(words);
    expect(container.querySelector('b')?.textContent).toBe(bold);
  });

  it('restores from the tag', () => {
    const onRestore = jest.fn();
    render(<RowTag kind="deleted" onRestore={onRestore} />);
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it('says in words what a marked cell is', () => {
    expect(render(<CellNote mark="changed" />).container.textContent).toBe('Changed');
    expect(render(<CellNote mark="bad" />).container.textContent).toBe('Not saved');
    expect(render(<CellNote mark="review" name="Paolo Reyes" value="6 min" />).container.textContent).toBe('Paolo saved 6 min');
  });
});

describe('editor parts (issue 542)', () => {
  const foot = () => ({ onCancel: jest.fn(), onSave: jest.fn() });

  it('has Cancel then Save, with Save off until something changed', () => {
    const handlers = foot();
    const view = render(<EditorFoot dirty={false} {...handlers} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Save']);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    view.rerender(<EditorFoot dirty {...handlers} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(handlers.onSave).toHaveBeenCalledTimes(1);
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows Saving in the button, takes no press, then Try again under the note', () => {
    const handlers = foot();
    const view = render(<EditorFoot dirty phase="saving" {...handlers} />);
    fireEvent.click(screen.getByRole('button', { name: 'Saving' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(handlers.onSave).not.toHaveBeenCalled();
    expect(handlers.onCancel).not.toHaveBeenCalled();
    view.rerender(<EditorFoot dirty phase="failed" note={<SaveFailedNote />} {...handlers} />);
    const note = screen.getByRole('alert');
    expect(note).toHaveTextContent('Could not save. Your changes are still here.');
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(note.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each<[string[], string[], string]>([
    [['Duration'], ['Title'], 'Duration is not saved. The title is saved.'],
    [['Title', 'Duration'], ['Detail'], 'Title and duration are not saved. The detail is saved.'],
    [['Detail'], ['LED / Live screens', 'Title'], 'Detail is not saved. The LED / Live screens and title are saved.'],
    [['Duration'], [], 'Could not save. Your changes are still here.'],
  ])('not saved %o, saved %o', (notSaved, saved, words) => {
    render(<SaveFailedNote partly={{ notSaved, saved }} />);
    expect(screen.getByRole('alert').textContent).toBe(words);
  });

  it('says a Save that got no answer may have been stored', () => {
    render(<SaveFailedNote unanswered />);
    expect(screen.getByRole('alert').textContent).toBe('No answer, so it may have been saved. Press Try again to check.');
  });

  it('says a Save from a tab older than the app was not stored, and does not say to try again', () => {
    render(<SaveFailedNote outdated />);
    expect(screen.getByRole('alert').textContent).toBe('Not saved, reload the page first.');
    cleanup();
    render(<SaveFailedNote outdated unanswered />);
    expect(screen.getByRole('alert').textContent).toBe('It may have been saved, reload the page first.');
  });

  it('marks a changed field with the dot and the word', () => {
    const { container } = render(<FieldChanged />);
    expect(container.textContent).toBe('Changed');
    expect(container.querySelector('.v3-dot')).not.toBeNull();
  });

  it('reads as a sentence when the other person has no name', () => {
    render(<DraftConflictNote fieldLabel="Duration" name=" " theirs="6 min" mine="4 min" onKeepMine={jest.fn()} onUseTheirs={jest.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Someone else saved Duration while you were editing.');
    expect(screen.getByRole('alert')).toHaveTextContent('Theirs: 6 min');
    expect(screen.getByRole('button', { name: 'Use theirs' })).toBeInTheDocument();
  });

  it('shows both values of a field someone else saved, and takes a pick', () => {
    const onKeepMine = jest.fn();
    const onUseTheirs = jest.fn();
    render(<DraftConflictNote fieldLabel="Duration" name="Paolo Reyes" theirs="6 min" mine="4 min" onKeepMine={onKeepMine} onUseTheirs={onUseTheirs} />);
    const note = screen.getByRole('alert');
    expect(note).toHaveTextContent('Paolo Reyes saved Duration while you were editing. Yours is not saved.');
    expect(note).toHaveTextContent('Paolo’s: 6 min · Yours: 4 min');
    fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use Paolo’s' }));
    expect(onKeepMine).toHaveBeenCalledTimes(1);
    expect(onUseTheirs).toHaveBeenCalledTimes(1);
  });
});

describe('DiscardedToast (issue 542)', () => {
  afterEach(() => jest.useRealTimers());

  it('offers Undo for 10 seconds, also when the host renders again meanwhile', () => {
    jest.useFakeTimers();
    const onUndo = jest.fn();
    const onExpire = jest.fn();
    const view = render(<DiscardedToast count={6} onUndo={onUndo} onExpire={() => onExpire()} />);
    expect(screen.getByRole('status')).toHaveTextContent('6 changes discarded');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    act(() => void jest.advanceTimersByTime(6000));
    view.rerender(<DiscardedToast count={6} onUndo={onUndo} onExpire={() => onExpire()} />);
    act(() => void jest.advanceTimersByTime(3999));
    expect(onExpire).not.toHaveBeenCalled();
    act(() => void jest.advanceTimersByTime(1));
    expect(onExpire).toHaveBeenCalledTimes(1);
  });
});
