/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { readFileSync } from 'fs';
import { SongVideo } from '../SongVideo';

const onlineDescriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
afterEach(() => {
  if (onlineDescriptor) Object.defineProperty(navigator, 'onLine', onlineDescriptor);
  else Reflect.deleteProperty(navigator, 'onLine');
});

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


test('keeps the same frame offline, but waits again for a different video', () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  const { rerender } = render(<SongVideo title="Song" url="https://youtu.be/M7lc1UVf-VE" />);
  const frame = screen.getByTitle('Song on YouTube');
  expect(frame).toHaveAttribute('allow', 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen');
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  act(() => window.dispatchEvent(new Event('offline')));
  expect(screen.getByTitle('Song on YouTube')).toBe(frame);
  rerender(<SongVideo title="Other" url="https://youtu.be/Ij-OyBWfwpQ" />);
  expect(screen.queryByTitle('Other on YouTube')).toBeNull();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  act(() => window.dispatchEvent(new Event('online')));
  expect(screen.getByTitle('Other on YouTube')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/Ij-OyBWfwpQ');
});

test.each(['short', 'M7lc1UVf-VEextra'])('does not embed incomplete or oversized id %s', (id) => {
  render(<SongVideo title="Song" url={`https://www.youtube.com/watch?v=${id}`} />);
  expect(screen.getByRole('link', { name: 'Watch on YouTube' })).toBeInTheDocument();
  expect(screen.queryByTitle('Song on YouTube')).toBeNull();
});


test('both song window stylesheets import the video styles first', () => {
  expect(readFileSync('src/v3/songs/library.css', 'utf8').startsWith("@import './song-video.css';")).toBe(true);
  expect(readFileSync('src/v3/actions/actions.css', 'utf8').startsWith("@import '../songs/song-video.css';")).toBe(true);
});
