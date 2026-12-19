/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import type { ServicePhase } from '../lifecycle';
import { useEditVisit } from '../useEditVisit';

/* The edit visit (SPEC 13.4) since 2026-12-20: planners edit during a service, so editing starts on. */

interface Props {
  serviceId: number;
  canEdit: boolean;
  phase: ServicePhase;
  initialEditing?: boolean;
}

const visit = (initialProps: Props) => renderHook((props: Props) => useEditVisit(props), { initialProps });

describe('useEditVisit', () => {
  it('starts with editing on for a planner on a running service, so nothing is read first', () => {
    const { result } = visit({ serviceId: 1, canEdit: true, phase: 'running' });
    expect(result.current.editing).toBe(true);
    expect(result.current.readFirst).toBe(false);
  });

  it('starts with editing on for an upcoming service too', () => {
    const { result } = visit({ serviceId: 1, canEdit: true, phase: 'upcoming' });
    expect(result.current.editing).toBe(true);
    expect(result.current.readFirst).toBe(false);
  });

  it('Finish editing (setEditing(false)) reads first on a running service, and Edit turns editing back on', () => {
    const { result } = visit({ serviceId: 1, canEdit: true, phase: 'running' });
    act(() => result.current.setEditing(false));
    expect(result.current.editing).toBe(false);
    expect(result.current.readFirst).toBe(true);
    act(() => result.current.setEditing(true));
    expect(result.current.editing).toBe(true);
    expect(result.current.readFirst).toBe(false);
  });

  it('fixtures can start reading with initialEditing: false', () => {
    const { result } = visit({ serviceId: 1, canEdit: true, phase: 'running', initialEditing: false });
    expect(result.current.editing).toBe(false);
    expect(result.current.readFirst).toBe(true);
  });

  it('a new service starts with editing on again, even after Finish editing on the last one', () => {
    const { result, rerender } = visit({ serviceId: 1, canEdit: true, phase: 'running' });
    act(() => result.current.setEditing(false));
    expect(result.current.readFirst).toBe(true);
    rerender({ serviceId: 2, canEdit: true, phase: 'running' });
    expect(result.current.editing).toBe(true);
    expect(result.current.readFirst).toBe(false);
  });

  it('never edits for someone who cannot edit, and never reads first for them either', () => {
    const { result, rerender } = visit({ serviceId: 1, canEdit: false, phase: 'running', initialEditing: true });
    expect(result.current.editing).toBe(false);
    expect(result.current.readFirst).toBe(false);
    act(() => result.current.setEditing(true));
    expect(result.current.editing).toBe(false);
    expect(result.current.readFirst).toBe(false);
    rerender({ serviceId: 2, canEdit: false, phase: 'running' });
    expect(result.current.editing).toBe(false);
    expect(result.current.readFirst).toBe(false);
  });
});
