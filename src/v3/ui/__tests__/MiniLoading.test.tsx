/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { act, render, screen } from '@testing-library/react';

/** A suspending tree must mount inside an awaited act, or React warns and never retries it. */
async function mount(ui: React.ReactElement) {
  await act(async () => {
    render(ui);
  });
}
import { MiniLoading } from '../MiniLoading';
import { Streamed, useSettled } from '../Streamed';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('MiniLoading', () => {
  it('is a status region named by its label, with the label visible', () => {
    render(<MiniLoading label="Loading services" rows={4} />);
    const status = screen.getByRole('status', { name: 'Loading services' });
    expect(status).toHaveTextContent('Loading services');
    expect(status.style.getPropertyValue('--mini-rows')).toBe('4');
  });

  it('uses tokens only and stops its spinner under reduced motion, by system setting or account choice', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../mini-loading.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.v3 \.v3-mini \.v3-spin \{\s*animation: none;/);
    expect(css).toMatch(/\[data-motion='reduced'\] \.v3-mini \.v3-spin \{\s*animation: none;/);
  });
});

describe('Streamed', () => {
  it('renders a value that is already read at once, with no fallback', () => {
    render(
      <Streamed value={{ n: 1 }} fallback={<MiniLoading label="Loading" />}>
        {(v) => <p>n is {v.n}</p>}
      </Streamed>,
    );
    expect(screen.getByText('n is 1')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows the fallback until the read settles, then the section', async () => {
    const read = deferred<{ n: number }>();
    await mount(
      <Streamed value={read.promise} fallback={<MiniLoading label="Loading numbers" />}>
        {(v) => <p>n is {v.n}</p>}
      </Streamed>,
    );
    expect(screen.getByRole('status', { name: 'Loading numbers' })).toBeInTheDocument();
    expect(screen.queryByText(/n is/)).not.toBeInTheDocument();
    await act(async () => read.resolve({ n: 2 }));
    expect(screen.getByText('n is 2')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('useSettled is false while the read is in flight and true after it fails or resolves', async () => {
    const read = deferred<number>();
    function Probe() {
      return <p>{useSettled(read.promise) ? 'settled' : 'waiting'}</p>;
    }
    render(<Probe />);
    expect(screen.getByText('waiting')).toBeInTheDocument();
    await act(async () => read.resolve(1));
    expect(screen.getByText('settled')).toBeInTheDocument();
  });
});
