/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { ACT, FIXTURE_SONGS, fixtureActions, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace } from '../ServiceWorkspace';

/*
 * SPEC 14.5 lifted row: a fixture's carried row is posed once, with the lift scale for the width: 102% from 900,
 * 97% under. When hydrating, the width is not known on the first paint, so the pose waits for it.
 */

let narrow: boolean | undefined;
jest.mock('@/v3/live-edit/useViewport', () => ({
  useViewportFlags: () => ({ tiny: false, landscape: false, narrow }),
}));

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
});

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

function element() {
  const plan = fixturePlan({ canEdit: true });
  return (
    <ServiceWorkspace
      {...HEADING}
      songs={FIXTURE_SONGS}
      offline={false}
      plan={plan}
      actions={fixtureActions(plan)}
      initial={{ reorder: { carry: { id: ACT.mc2, to: 3 } } }}
    />
  );
}

const lifted = () => screen.getByRole('list', { name: 'Service flow' }).querySelector<HTMLElement>(':scope > li[data-lifted]');

describe('the carried row of a fixture', () => {
  it('is lifted to 102% at 900 and up', () => {
    narrow = false;
    render(element());
    expect(lifted()?.style.scale).toBe('1.02');
  });

  it('is lifted to 97% under 900', () => {
    narrow = true;
    render(element());
    expect(lifted()?.style.scale).toBe('0.97');
  });

  it('waits for the width, then is posed once at the scale for it', () => {
    narrow = undefined;
    const { rerender } = render(element());
    expect(lifted()).toBeNull();
    narrow = false;
    rerender(element());
    expect(lifted()?.style.scale).toBe('1.02');
    // A later change of width does not pose it again.
    narrow = true;
    rerender(element());
    expect(lifted()?.style.scale).toBe('1.02');
  });
});
