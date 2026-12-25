/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

// Required inside each test, so a missing or broken welcome fails the test and not only the suite's load.
const welcome = (path: string) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Welcome } = require('../Welcome');
  render(<Welcome path={path} live="quiet" />);
  return screen.queryByRole('dialog', { name: 'Look and text size' });
};

beforeEach(() => window.localStorage.clear());

describe('a page that failed to load (W1, W2)', () => {
  it.each([
    ['the error page', '/roster', 'v3-note v3-note-bad v3-recovery-note'],
    ["Home's day", '/', 'v3-note v3-note-bad'],
    ["Services' list", '/services', 'v3-svcs-err'],
  ])('keeps the welcome closed over %s, and records nothing', (_what, path, className) => {
    render(
      <main>
        <div className={className} role="alert">
          could not be loaded
        </div>
      </main>,
    );
    expect(welcome(path)).not.toBeInTheDocument();
    expect(window.localStorage).toHaveLength(0);
  });

  it('opens over a page with an empty alert region', () => {
    render(
      <main>
        <div role="alert" />
      </main>,
    );
    expect(welcome('/')).toBeInTheDocument();
  });
});
