/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { readFileSync } from 'fs';
import { SongVideo } from '../SongVideo';

test('keeps a safe link when the address has no video', () => {
  render(<SongVideo title="Song" url="https://www.youtube.com/playlist?list=123" />);
  expect(screen.getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('href', 'https://www.youtube.com/playlist?list=123');
  expect(screen.queryByTitle('Song on YouTube')).toBeNull();
});

test('site policy allows the privacy enhanced player', () => {
  const config = readFileSync('next.config.js', 'utf8');
  expect(config).toMatch(/frame-src[^`]*https:\/\/www\.youtube-nocookie\.com/);
});

 test('does not mount a frame offline and reconnects', () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  const { unmount } = render(<><p>Lyrics remain</p><SongVideo title="Song" url="https://youtu.be/M7lc1UVf-VE" /></>);
  expect(screen.getByText('Lyrics remain')).toBeInTheDocument();
  expect(screen.queryByTitle('Song on YouTube')).toBeNull();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  act(() => window.dispatchEvent(new Event('online')));
  expect(screen.getByTitle('Song on YouTube')).toBeInTheDocument();
  unmount();
});
