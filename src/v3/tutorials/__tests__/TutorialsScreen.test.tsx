/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Tutorial } from '@/lib/v3/tutorials/manifest';
import { TutorialsScreen } from '../TutorialsScreen';

const files = (id: string) => ({ hd: `${id}-hd.mp4`, sd: `${id}-sd.mp4`, captions: `${id}.vtt`, poster: `${id}.jpg` });
const FOLLOW: Tutorial = {
  audience: 'follow', title: 'Follow the runsheet', summary: 'All of it', seconds: 100, files: files('follow'), slides: 'follow.pdf',
  chapters: [
    { id: 'follow-1', title: 'Sign in', summary: 'How to sign in', start: 0, seconds: 40, phone: false, files: files('follow-1') },
    { id: 'follow-2', title: 'Say yes or no', summary: 'Answer a request', start: 40, seconds: 65, phone: true, files: files('follow-2') },
  ],
};
const EDIT: Tutorial = { ...FOLLOW, audience: 'edit', title: 'Build a runsheet', files: files('edit'), chapters: [{ ...FOLLOW.chapters[0], id: 'edit-1', title: 'Create a service' }] };

const video = () => document.querySelector('video')!;
const sources = () => [...video().querySelectorAll('source')].map((source) => source.getAttribute('src'));

describe('TutorialsScreen', () => {
  let play: jest.SpyInstance;
  beforeEach(() => { play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined); });
  afterEach(() => play.mockRestore());

  it('offers the small file to phones first, the large one otherwise, with captions on', () => {
    render(<TutorialsScreen tutorials={[FOLLOW]} />);
    expect(sources()).toEqual(['/api/tutorials/media/follow-sd.mp4', '/api/tutorials/media/follow-hd.mp4']);
    expect(video().querySelector('source')).toHaveAttribute('media', '(max-width: 899px)');
    expect(video().querySelector('track')).toHaveAttribute('default');
    expect(screen.getByRole('link', { name: 'Slides (PDF)' })).toHaveAttribute('href', '/api/tutorials/media/follow.pdf');
  });

  it('jumps to a chapter in the full video, and plays its own file under Short clips', () => {
    render(<TutorialsScreen tutorials={[FOLLOW]} />);
    fireEvent.click(screen.getByRole('button', { name: /Say yes or no/ }));
    expect(video().currentTime).toBe(40);
    expect(play).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Short clips' }));
    expect(sources()[1]).toBe('/api/tutorials/media/follow-2-hd.mp4');
    expect(screen.getByRole('button', { name: /Say yes or no/ })).toHaveTextContent('1:05');
    // Switching over only loads the clip. Picking one starts it, also when it is the clip already there.
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Say yes or no/ }));
    expect(play).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }));
    expect(sources()[1]).toBe('/api/tutorials/media/follow-1-hd.mp4');
    expect(play).toHaveBeenCalledTimes(3);
    expect(play.mock.contexts[2]).toBe(video());
  });

  it('marks the clip that is loaded, and no chapter once the full video starts over', () => {
    render(<TutorialsScreen tutorials={[FOLLOW]} />);
    const current = () => document.querySelector('.v3-tut-row[aria-current]')?.textContent ?? null;
    expect(current()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Short clips' }));
    expect(current()).toContain('Sign in');
    fireEvent.click(screen.getByRole('button', { name: /Say yes or no/ }));
    expect(current()).toContain('Say yes or no');
    fireEvent.click(screen.getByRole('button', { name: 'Full video' }));
    expect(current()).toBeNull();
  });

  it('starts nothing when someone only changes tab', () => {
    render(<TutorialsScreen tutorials={[FOLLOW, EDIT]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Short clips' }));
    fireEvent.click(screen.getByRole('button', { name: /Create a service/ }));
    fireEvent.click(screen.getByRole('button', { name: 'For everyone' }));
    expect(play).toHaveBeenCalledTimes(1);
    expect(video().autoplay).toBe(false);
  });

  it('shows no tabs to someone with one tutorial, and opens the last one for someone with more', () => {
    const { unmount } = render(<TutorialsScreen tutorials={[FOLLOW]} />);
    expect(screen.queryByRole('group', { name: 'Who it is for' })).toBeNull();
    unmount();
    render(<TutorialsScreen tutorials={[FOLLOW, EDIT]} />);
    const tabs = within(screen.getByRole('group', { name: 'Who it is for' }));
    expect(tabs.getByRole('button', { name: 'For editors' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(tabs.getByRole('button', { name: 'For everyone' }));
    expect(screen.getByRole('heading', { name: 'Follow the runsheet' })).toBeInTheDocument();
  });

  it('opens the clip an address asks for, and the usual video for an unknown one', () => {
    const { unmount } = render(<TutorialsScreen tutorials={[FOLLOW, EDIT]} openChapter="follow-2" />);
    expect(sources()[1]).toBe('/api/tutorials/media/follow-2-hd.mp4');
    unmount();
    render(<TutorialsScreen tutorials={[FOLLOW, EDIT]} openChapter="nope" />);
    expect(sources()[1]).toBe('/api/tutorials/media/edit-hd.mp4');
  });

  it('lists only chapters with phone tips when asked', () => {
    render(<TutorialsScreen tutorials={[FOLLOW]} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Phone tips only' }));
    expect(screen.queryByRole('button', { name: /Sign in/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Say yes or no/ })).toBeInTheDocument();
  });

  it('says so when there is nothing yet', () => {
    render(<TutorialsScreen tutorials={[]} />);
    expect(screen.getByText('No tutorials yet. Check back soon.')).toBeInTheDocument();
  });
});
