/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { G286Editor, G286EditorEmpty, G286Staff, G286Volunteer, R422GlobalTimeline } from '../fixtures/global';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('../workspace.css', () => ({}));

const rolePickers = () => screen.queryAllByRole('button', { name: /Change$/ });
const rosterBadge = () => screen.queryAllByLabelText(/needs a response/);

describe('G286 Global rundown fixtures match the stamped renders', () => {
  it('editor with activities: Roster badge and a picker for each key role', () => {
    render(<G286Editor />);
    expect(rosterBadge().length).toBeGreaterThan(0);
    expect(rolePickers()).toHaveLength(4);
  });

  it('editor just after Create (M07, D09): no Roster badge', () => {
    render(<G286EditorEmpty />);
    expect(rosterBadge()).toHaveLength(0);
  });

  it('R422 is the Global Timeline with unlinked key roles, and its note names no campus', () => {
    render(<R422GlobalTimeline />);
    const notes = screen.getAllByText(/not linked to the Rock roster yet/);
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) expect(note.textContent).toMatch(/^These roles are not linked to the Rock roster yet\./);
  });

  it('view-only people get plain key-role names, no pickers', () => {
    const staff = render(<G286Staff />);
    expect(rolePickers()).toHaveLength(0);
    staff.unmount();
    render(<G286Volunteer />);
    expect(rolePickers()).toHaveLength(0);
  });
});
