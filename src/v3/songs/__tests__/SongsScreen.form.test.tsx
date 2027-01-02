/**
 * @jest-environment jsdom
 *
 * Edit and New song (issue 669, A4) on the real screen, over the fixtures' stand-in for Rock.
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SongChanges } from '@/lib/v3/songs/edit';
import type { SongFormAnswer, SongSaveAnswer } from '@/lib/v3/songs/types';
import { fixtureEditing, fixtureForm, fixtureHistory, fixturePage, fixturePageUsage, fixtureSong, FIXTURE_NOW, mockLibrary } from '../fixtures/data';
import { stepped } from '../fixtures/steps';
import { SongsScreen, type SongsLoaders, type SongsScreenProps } from '../SongsScreen';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

type Editing = NonNullable<SongsLoaders['editing']>;

function mount(search = '', { canEdit = true, over = {}, loaders = {}, props = {} }: { canEdit?: boolean; over?: Partial<Editing>; loaders?: Partial<SongsLoaders>; props?: Partial<SongsScreenProps> } = {}) {
  window.history.pushState(null, '', '/songs' + search);
  const fake = { ...fixtureEditing(), ...over };
  const editing = { form: jest.fn(fake.form), save: jest.fn(fake.save), add: jest.fn(fake.add), title: jest.fn(fake.title) };
  const all: SongsLoaders = {
    page: async (query) => fixturePage(canEdit, query, fake.library(mockLibrary())),
    usage: async (ids) => fixturePageUsage(ids),
    song: async (id) => {
      const song = fixtureSong(id, canEdit);
      return song ? { ok: true, canEdit, song } : { ok: false, error: 'no', notFound: true };
    },
    history: async (id) => ({ ok: true, history: fixtureHistory(id)! }),
    editing,
    ...loaders,
  };
  const view = (more: Partial<SongsScreenProps> = {}) => (
    <div className="v3">
      <SongsScreen loaders={all} now={FIXTURE_NOW} {...props} {...more} />
    </div>
  );
  const rendered = render(view());
  return { editing, rerender: (more: Partial<SongsScreenProps>) => rendered.rerender(view(more)) };
}

const params = () => new URLSearchParams(window.location.search);
const field = (name: string) => screen.findByLabelText<HTMLInputElement>(name);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** The save bar's own Cancel. */
const cancel = () => fireEvent.click(within(document.querySelector<HTMLElement>('.sg-save')!).getByRole('button', { name: 'Cancel' }));
const save = () => act(async () => void fireEvent.click(button(/^(Save|Try again)$/)));
const facts = () => document.querySelector('.sg-facts')?.textContent;
const titles = () => Array.from(document.querySelectorAll('.sg-tbl .sg-t'), (el) => el.textContent);
const paste = (el: HTMLElement, text: string) => fireEvent.paste(el, { clipboardData: { getData: () => text } });

const goBack = () => stepped(() => window.history.back());

beforeEach(() => {
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo;
  window.history.pushState(null, '', '/songs');
});
afterEach(cleanup);

describe('who gets it, and where', () => {
  it('an editor gets New song and Edit, and an archived song has no Edit', async () => {
    mount('?song=1001');
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeEnabled();
    expect(button('New song')).toBeEnabled();
    cleanup();
    mount('?song=1004&edit=1');
    expect(await screen.findByText('Archived.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Edit|Save)$/ })).toBeNull();
  });

  it('a reader gets the song or the list for the address of a form', async () => {
    const { editing } = mount('?song=1001&edit=1', { canEdit: false });
    await waitFor(() => expect(facts()).toContain('Original keyG'));
    expect(screen.queryByRole('button', { name: /^(Edit|Save|New song)$/ })).toBeNull();
    cleanup();
    mount('?new=1', { canEdit: false });
    await waitFor(() => expect(titles()).toHaveLength(35));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(editing.form).not.toHaveBeenCalled();
  });

  it('is off without a connection, and says why', async () => {
    mount('?song=1001', { props: { online: false } });
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(button('Edit')).toHaveAccessibleDescription('Songs need a connection.');
    expect(button('New song')).toBeDisabled();
    expect(button('New song')).toHaveAccessibleDescription('Songs need a connection.');
    cleanup();
    mount('?song=1001&edit=1', { props: { online: false } });
    type(await field('Songwriter'), 'Someone');
    expect(button('Save')).toBeDisabled();
    expect(document.querySelector('.sg-save-msg')).toHaveTextContent('Songs need a connection.');
  });

  it('tells an editor with an empty library what New song does', async () => {
    mount('', { loaders: { page: async (query) => fixturePage(true, query, { songs: [], words: {}, usage: {} }) } });
    expect(await screen.findByText('New song adds the first one, for every campus.')).toBeInTheDocument();
  });
});

describe('the address and the focus', () => {
  it('Edit is a step of its own: Back gives the song, with the focus on Edit, and then the list', async () => {
    mount('?find=anchor');
    await waitFor(() => expect(titles()).toEqual(['Anchor Deep']));
    fireEvent.click(button('Anchor Deep'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(params().get('edit')).toBe('1');
    await field('Title');
    expect(screen.getByRole('form', { name: 'Edit song' })).toHaveFocus();
    await goBack();
    expect(params().get('edit')).toBeNull();
    expect(button('Edit')).toHaveFocus();
    await goBack();
    expect(params().toString()).toBe('find=anchor');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Cancel goes back from a form opened by a press, and stays in Songs from a link', async () => {
    mount('?song=1002&edit=1');
    await field('Title');
    cancel();
    await waitFor(() => expect(params().toString()).toBe('song=1002'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    await field('Title');
    await stepped(() => cancel());
    expect(params().toString()).toBe('song=1002');
  });

  it('New song opens on its title, and closing it gives the focus back to New song', async () => {
    mount('?key=G');
    await waitFor(() => expect(titles()).toHaveLength(8));
    fireEvent.click(button('New song'));
    expect(params().toString()).toBe('key=G&new=1');
    expect(await field('Title')).toHaveFocus();
    await stepped(() => fireEvent.click(button('Close')));
    expect(params().toString()).toBe('key=G');
    expect(button('New song')).toHaveFocus();
  });

  it('a filter chosen under the form stays, and Back does not open the form again', async () => {
    mount('');
    await waitFor(() => expect(titles()).toHaveLength(35));
    fireEvent.click(button('Anchor Deep'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type(await field('BPM'), '96');
    fireEvent.click(button('Filters'));
    fireEvent.click(button('Key'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^D/ }));
    expect(await field('BPM')).toHaveValue('96');
    await save();
    await waitFor(() => expect(params().toString()).toBe('song=1002&key=D'));
    expect(facts()).toContain('BPM96');
    await goBack();
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('another song taken from a form leaves no step of the form behind', async () => {
    mount('');
    await waitFor(() => expect(titles()).toHaveLength(35));
    fireEvent.click(button('All My Days'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    await field('Title');
    await stepped(() => fireEvent.click(button('Anchor Deep')));
    expect(params().toString()).toBe('song=1002');
    await goBack();
    expect(params().toString()).toBe('');
  });
});

describe('saving', () => {
  it('is off until something changed, sends only that, and the song, the list and Find know it', async () => {
    const { editing } = mount('?song=1002&edit=1');
    const bpm = await field('BPM');
    expect(button('Save')).toBeDisabled();
    expect(document.querySelector('.sg-save-msg')).toHaveTextContent('One library: this changes the song for every campus.');
    type(bpm, '96');
    type(await field('Original key'), 'E');
    type(await field('Words of Chorus'), 'Zebra crossing');
    await save();
    const [id, base, next] = editing.save.mock.calls[0];
    expect([id, base.key, base.bpm, Object.keys(next).sort()]).toEqual([1002, 'D', '', ['bpm', 'key', 'sections']]);
    expect(next).toMatchObject({ key: 'E', bpm: '96' });
    await waitFor(() => expect(facts()).toContain('Original keyEBPM96'));
    expect(screen.getByText('Saved for every campus')).toBeInTheDocument();
    expect(button('Anchor Deep').closest('tr')).toHaveTextContent(/E96/);
    expect(params().get('edit')).toBeNull();
    type(screen.getByRole('searchbox'), 'zebra');
    await waitFor(() => expect(titles()).toEqual(['Anchor Deep']));
  });

  it('says what is wrong at each field, puts the focus on the first and sends nothing', async () => {
    const { editing } = mount('?song=1001&edit=1');
    type(await field('Title'), ' ');
    type(await field('BPM'), '7200');
    await save();
    expect(await field('Title')).toHaveAccessibleDescription('Give the song a title.');
    expect(await field('BPM')).toHaveAccessibleDescription('A number from 30 to 300.');
    await waitFor(async () => expect(await field('Title')).toHaveFocus());
    expect(editing.save).not.toHaveBeenCalled();
  });

  it('keeps everything typed when it was not saved, and Try again saves it', async () => {
    const { editing } = mount('?song=1002&edit=1', { over: fixtureEditing({ lost: 1 }) });
    type(await field('BPM'), '90');
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. Check your connection and try again. What you typed is kept.');
    expect(await field('BPM')).toHaveValue('90');
    fireEvent.click(button('Try again'));
    await waitFor(() => expect(facts()).toContain('BPM90'));
    expect(editing.save).toHaveBeenCalledTimes(2);
  });

  it('gives the words of the server when it refuses, and shows its errors at their fields', async () => {
    const answers: SongSaveAnswer[] = [
      { ok: false, error: 'Only runsheet editors can change songs.' },
      { ok: false, error: 'Digits only.', fields: { ccli: 'Digits only.' } },
    ];
    mount('?song=1002&edit=1', { over: { save: async () => answers.shift()! } });
    type(await field('Songwriter'), 'Someone');
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent('Only runsheet editors can change songs. What you typed is kept.');
    await save();
    expect(await field('CCLI')).toHaveAccessibleDescription('Digits only.');
    expect(await field('Songwriter')).toHaveValue('Someone');
  });

  it('takes nothing typed while the save is on its way', async () => {
    let answer: (value: SongSaveAnswer) => void = () => undefined;
    const { editing } = mount('?song=1002&edit=1', { over: { save: () => new Promise((resolve) => (answer = resolve)) } });
    type(await field('Songwriter'), 'Someone');
    await save();
    type(await field('Songwriter'), 'Someone else');
    expect(await field('Songwriter')).toHaveValue('Someone');
    fireEvent.click(button('Saving'));
    expect(editing.save).toHaveBeenCalledTimes(1);
    await act(async () => answer({ ok: false, error: 'no' }));
    type(await field('Songwriter'), 'Someone else');
    expect(await field('Songwriter')).toHaveValue('Someone else');
  });
});

it('shows what was saved until the songs are read again, and then what Rock holds', async () => {
  let bpm = '';
  let release: () => void = () => undefined;
  let held: Promise<void> | null = null;
  /** The mock's songs, with what Rock holds of the edited one. */
  const rock = () => ({ ...mockLibrary(), songs: mockLibrary().songs.map((song) => (song.id === 1002 && bpm ? { ...song, bpm } : song)) });
  const { rerender } = mount('?song=1002&edit=1', {
    loaders: {
      page: async (query) => {
        await held;
        return fixturePage(true, query, rock());
      },
      song: async () => {
        await held;
        return { ok: true as const, canEdit: true, song: { ...fixtureSong(1002, true)!, bpm } };
      },
    },
  });
  type(await field('BPM'), '96');
  bpm = '96';
  await save();
  await waitFor(() => expect(facts()).toContain('BPM96'));
  bpm = '100';
  held = new Promise((resolve) => (release = resolve));
  rerender({ access: 'changed' });
  await stepped(() => undefined);
  const listed = () => button('Anchor Deep').closest('tr')!.textContent;
  expect([facts(), listed()]).toEqual([expect.stringContaining('BPM96'), expect.stringContaining('D96')]);
  release();
  await waitFor(() => expect(facts()).toContain('BPM100'));
  expect(listed()).toContain('D100');
});

describe('changed by someone else', () => {
  const other: SongChanges = { key: 'A', bpm: '96', artist: 'Another Band' };
  const choice = (group: string, who: string) => within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name: new RegExp('^' + who) });

  it('asks for each detail that differs, and saves the chosen values with the rest', async () => {
    mount('?song=1002&edit=1', { over: fixtureEditing({ other }) });
    type(await field('Original key'), 'E');
    type(await field('BPM'), '90');
    type(await field('CCLI'), '123');
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Someone else changed this song while you were editing. Choose the original key and the BPM to keep. Your other changes are saved either way.',
    );
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
    expect(choice('Original key', 'Yours')).toBeChecked();
    expect(choice('Original key', 'Yours')).toHaveTextContent('Original key E');
    expect(choice('Original key', 'Someone else')).toHaveTextContent('Original key A');
    fireEvent.click(choice('Original key', 'Someone else'));
    await save();
    await waitFor(() => expect(facts()).toMatch(/^Original keyABPM90.*CCLI123$/));
    // What they did not touch is as the other person left it.
    expect(document.querySelector('.sg-bar p')).toHaveTextContent('Another Band');
  });

  it('takes their lyrics and links where they are chosen, and never writes over them', async () => {
    const theirs = { sections: [{ title: 'Verse 1', content: 'Their words' }], sheets: [{ label: 'Their chart', url: 'https://files.example/theirs.pdf' }] };
    const { editing } = mount('?song=1002&edit=1', { over: fixtureEditing({ other: theirs }) });
    type(await field('Words of Verse 1'), 'My words');
    fireEvent.click(button('Add a link'));
    type(await field('Address of link 1'), 'https://files.example/mine.pdf');
    await save();
    await screen.findByRole('radiogroup', { name: 'Lyrics' });
    expect(choice('Lyrics', 'Yours')).toHaveTextContent('My words');
    expect(choice('Chord sheets', 'Someone else')).toHaveTextContent('Their chart https://files.example/theirs.pdf');
    fireEvent.click(choice('Lyrics', 'Someone else'));
    fireEvent.click(choice('Chord sheets', 'Someone else'));
    await save();
    await waitFor(() => expect(document.querySelector('.sg-lyrics')).toHaveTextContent('Their words'));
    expect(screen.getByRole('link', { name: 'Their chart' })).toHaveAttribute('href', 'https://files.example/theirs.pdf');
    expect(editing.save.mock.calls[1][2]).toEqual({});
  });

  it('keeps what is typed after the other value was chosen', async () => {
    const { editing } = mount('?song=1002&edit=1', { over: fixtureEditing({ other }) });
    type(await field('Original key'), 'E');
    await save();
    await screen.findByRole('radiogroup', { name: 'Original key' });
    fireEvent.click(choice('Original key', 'Someone else'));
    type(screen.getByLabelText('Original key', { selector: 'select' }), 'F');
    expect(choice('Original key', 'Yours')).toBeChecked();
    await save();
    await waitFor(() => expect(facts()).toContain('Original keyF'));
    expect(editing.save.mock.calls[1].slice(1)).toEqual([{ key: 'A' }, { key: 'F' }]);
  });

  it('asks again when it was changed once more', async () => {
    const now = { ...fixtureForm(1002)!, key: 'A' };
    const answers: SongSaveAnswer[] = [
      { ok: false, error: 'x', conflict: { key: 'A' } },
      { ok: false, error: 'x', conflict: { key: 'B' } },
      { ok: true, form: now, song: fixtureSong(1002, true)! },
    ];
    const { editing } = mount('?song=1002&edit=1', { over: { save: async () => answers.shift()! } });
    type(await field('Original key'), 'E');
    await save();
    await save();
    expect(choice('Original key', 'Someone else')).toHaveTextContent('Original key B');
    await save();
    expect(editing.save.mock.calls.map(([, base, next]) => [base.key, next.key])).toEqual([['D', 'E'], ['A', 'E'], ['B', 'E']]);
  });
});

describe('leaving with changes', () => {
  const asked = () => screen.queryByRole('dialog', { name: 'Leave without saving?' });

  it('asks on Back at once, Keep editing keeps it, Discard goes', async () => {
    mount('?song=1002');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type(await field('Songwriter'), 'Someone');
    await goBack();
    expect(asked()).toHaveTextContent('Your changes to this song are not saved yet.');
    expect(params().get('edit')).toBe('1');
    fireEvent.click(button('Keep editing'));
    expect(await field('Songwriter')).toHaveValue('Someone');
    await goBack();
    await stepped(() => fireEvent.click(button('Discard')));
    await waitFor(() => expect(params().toString()).toBe('song=1002'));
    expect(screen.queryByLabelText('Songwriter')).toBeNull();
  });

  it.each(['Cancel', 'Close', 'Bright Morning', 'New song'])('asks on %s', async (name) => {
    mount('?song=1002&edit=1');
    type(await field('Songwriter'), 'Someone');
    if (name === 'Cancel') cancel();
    else fireEvent.click(button(name));
    expect(asked()).not.toBeNull();
    await act(async () => void fireEvent.click(button('Discard')));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit song' })).toBeNull());
  });

  it('asks on Escape and on closing the page, and for a theme not added yet', async () => {
    mount('?song=1002&edit=1');
    const closes = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    const themes = await field('Themes');
    expect(closes()).toBe(true);
    fireEvent.change(themes, { target: { value: 'Ho' } });
    expect(closes()).toBe(false);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(asked()).not.toBeNull();
  });

  it('does not ask when nothing changed, or for a filter of the list', async () => {
    mount('?song=1002&edit=1');
    const artist = await field('Songwriter');
    type(artist, 'Someone');
    fireEvent.click(button('Filters'));
    fireEvent.click(button('Archived'));
    expect(asked()).toBeNull();
    expect(await field('Songwriter')).toHaveValue('Someone');
    type(await field('Songwriter'), 'Northfield Collective');
    cancel();
    expect(asked()).toBeNull();
  });

  it('goes to the new form from a changed one, with the list one step back', async () => {
    mount('');
    await waitFor(() => expect(titles()).toHaveLength(35));
    fireEvent.click(button('Anchor Deep'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type(await field('Songwriter'), 'Someone');
    fireEvent.click(button('New song'));
    await stepped(() => fireEvent.click(button('Discard')));
    expect(params().toString()).toBe('new=1');
    expect(screen.getByRole('form', { name: 'New song' })).toBeInTheDocument();
    expect(await field('Songwriter')).toHaveValue('');
    await goBack();
    expect(params().toString()).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  const saveThere = () => within(asked()!).getByRole('button', { name: 'Save' });

  it('Save there saves and goes on, with a theme not added yet', async () => {
    const { editing } = mount('?song=1002&edit=1');
    type(await field('Songwriter'), 'Someone');
    fireEvent.change(await field('Themes'), { target: { value: 'Brand new theme' } });
    fireEvent.click(button('Bright Morning'));
    expect(saveThere()).toBeEnabled();
    await act(async () => void fireEvent.click(saveThere()));
    await waitFor(() => expect(params().toString()).toBe('song=1003'));
    expect(asked()).toBeNull();
    expect(editing.save).toHaveBeenCalledTimes(1);
    expect(editing.save.mock.calls[0][2]).toMatchObject({ artist: 'Someone', themes: expect.arrayContaining(['Brand new theme']) });
    expect(button('Anchor Deep').closest('tr')).toHaveTextContent('Someone');
    expect(screen.getByText('Saved for every campus')).toBeInTheDocument();
  });

  it('Save there adds a new song once and goes to the list', async () => {
    const { editing } = mount('?new=1');
    type(await field('Title'), 'Brand New Song');
    cancel();
    await act(async () => void fireEvent.click(saveThere()));
    await waitFor(() => expect(params().toString()).toBe(''));
    expect(titles()).toContain('Brand New Song');
    expect(editing.add).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a wrong value', async () => type(await field('BPM'), '7200'), {}],
    ['no connection', async () => type(await field('Songwriter'), 'Someone'), { online: false }],
  ])('Save there is off with %s', async (_why, change, props) => {
    const { editing } = mount('?song=1002&edit=1', { props });
    await field('Songwriter');
    await change();
    cancel();
    expect(saveThere()).toBeDisabled();
    expect(button('Discard')).toBeEnabled();
    expect(editing.save).not.toHaveBeenCalled();
  });

  it('a save there that fails keeps the form, what was typed, and says so', async () => {
    mount('?song=1002&edit=1', { over: fixtureEditing({ lost: 1 }) });
    type(await field('Songwriter'), 'Someone');
    fireEvent.click(button('Bright Morning'));
    await stepped(() => fireEvent.click(saveThere()));
    expect(asked()).toBeNull();
    expect(params().get('song')).toBe('1002');
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. Check your connection and try again. What you typed is kept.');
    expect(await field('Songwriter')).toHaveValue('Someone');
  });

  it('a save there that the server finds wrong puts the focus on that field', async () => {
    mount('?song=1002&edit=1', { over: { save: async () => ({ ok: false, error: 'No.', fields: { artist: 'No.' } }) } });
    type(await field('Songwriter'), 'Someone');
    cancel();
    await stepped(() => fireEvent.click(saveThere()));
    expect(asked()).toBeNull();
    expect(await field('Songwriter')).toHaveFocus();
  });

  it('a save there that meets a change of someone else gives the choice, and goes nowhere', async () => {
    mount('?song=1002&edit=1', { over: fixtureEditing({ other: { artist: 'Another Band' } }) });
    type(await field('Songwriter'), 'Someone');
    cancel();
    await stepped(() => fireEvent.click(saveThere()));
    expect(asked()).toBeNull();
    expect(screen.getByRole('radio', { name: /^Someone else, 2 min ago/ })).toBeInTheDocument();
    expect(params().get('edit')).toBe('1');
  });

  it('asked while a save was on its way, the question gives way to the choice that save came to', async () => {
    let answer: (value: SongSaveAnswer) => void = () => undefined;
    const { editing } = mount('?song=1002&edit=1', { over: { save: () => new Promise((resolve) => (answer = resolve)) } });
    type(await field('Songwriter'), 'Someone');
    await save();
    fireEvent.click(button('Bright Morning'));
    expect(asked()).not.toBeNull();
    await stepped(() => answer({ ok: false, error: 'Changed.', conflict: { artist: 'Another Band' } }));
    expect(asked()).toBeNull();
    // Rock gave no time: the card names no time.
    expect(screen.getByRole('radio', { name: 'Someone else Songwriter Another Band' })).toBeInTheDocument();
    expect(params().get('song')).toBe('1002');
    expect(editing.save).toHaveBeenCalledTimes(1);
  });

  it('goes where the person asked once a save that was on its way is done', async () => {
    let answer: (value: SongSaveAnswer) => void = () => undefined;
    const rock: { artist?: string } = {};
    mount('?song=1002&edit=1', {
      over: { save: () => new Promise((resolve) => (answer = resolve)) },
      loaders: {
        page: async (query) =>
          fixturePage(true, query, { ...mockLibrary(), songs: mockLibrary().songs.map((song) => (song.id === 1002 && rock.artist ? { ...song, artist: rock.artist } : song)) }),
      },
    });
    type(await field('Songwriter'), 'Someone');
    await save();
    fireEvent.click(button('Bright Morning'));
    expect(button('Discard')).toBeDisabled();
    rock.artist = 'Someone';
    await act(async () => answer({ ok: true, form: { ...fixtureForm(1002)!, artist: 'Someone' }, song: { ...fixtureSong(1002, true)!, artist: 'Someone' } }));
    await waitFor(() => expect(params().toString()).toBe('song=1003'));
    expect(button('Anchor Deep').closest('tr')).toHaveTextContent('Someone');
  });
});

describe('a new song', () => {
  it('points out a title that is there already and opens it', async () => {
    mount('?new=1');
    type(await field('Title'), 'unfailing');
    expect((await screen.findByText('Already in the library:')).closest('.v3-note')).toHaveTextContent('Already in the library: Unfailing · Cedar Row, original key G.');
    fireEvent.click(button('Open it'));
    await act(async () => void fireEvent.click(button('Discard')));
    await waitFor(() => expect(params().toString()).toBe('song=1032'));
  });

  it('is added once, opens with its words and is in the list', async () => {
    const { editing } = mount('?new=1');
    await field('Title');
    expect(document.querySelector('.sg-save-msg')).toHaveTextContent('One library: the song is added for every campus.');
    type(await field('Title'), 'Brand New Song');
    paste(await field('Words of Verse 1'), 'Verse 1\nLine a\n\nChorus\nLine c\n\nBridge\nLine d');
    expect(document.querySelectorAll('.sg-lyr')).toHaveLength(3);
    await save();
    await waitFor(() => expect(params().toString()).toBe('song=2001'));
    expect(document.querySelector('.sg-body')).toHaveTextContent('Line c');
    expect(await screen.findByText('36 songs · one library for every campus')).toBeInTheDocument();
    expect(titles()).toContain('Brand New Song');
    expect(screen.getByText('Song added for every campus')).toBeInTheDocument();
    expect(editing.add).toHaveBeenCalledTimes(1);
  });

  it('sent again after a lost answer, is the same song with what was changed since', async () => {
    const fake = fixtureEditing();
    let lost = true;
    const { editing } = mount('?new=1', {
      over: {
        ...fake,
        add: async (guid, song) => {
          const answer = await fake.add(guid, song);
          if (!lost) return answer;
          lost = false;
          throw new Error('No answer');
        },
      },
    });
    type(await field('Title'), 'Brand New Song');
    await save();
    type(await field('BPM'), '101');
    await save();
    await waitFor(() => expect(facts()).toContain('BPM101'));
    expect(editing.add.mock.calls[0][0]).toBe(editing.add.mock.calls[1][0]);
    expect(editing.save).toHaveBeenCalledWith(2001, { bpm: '' }, { bpm: '101' });
  });
});

it('a new song that was added after all, and then changed by someone else, keeps their change', async () => {
  const fake = fixtureEditing();
  let lost = true;
  const { editing } = mount('?new=1', {
    over: {
      ...fake,
      add: async (guid, song) => {
        const answer = await fake.add(guid, song);
        if (!lost) return answer;
        lost = false;
        await fake.save(2001, { bpm: '' }, { bpm: '72' });
        throw new Error('No answer');
      },
    },
  });
  type(await field('Title'), 'Brand New Song');
  await save();
  await screen.findByRole('button', { name: 'Try again' });
  type(await field('Songwriter'), 'Someone');
  await save();
  await waitFor(() => expect(facts()).toContain('BPM72'));
  expect(editing.save).toHaveBeenCalledWith(2001, { artist: '' }, { artist: 'Someone' });
});

describe('the fields', () => {
  it('shows a stored value outside the lists as it is and keeps it', async () => {
    const odd = { ...fixtureForm(1002)!, key: 'H', time: '144' };
    const { editing } = mount('?song=1002&edit=1', { over: { form: async (): Promise<SongFormAnswer> => ({ ok: true, form: odd }) } });
    expect(await field('Original key')).toHaveValue('H');
    expect(await field('Time')).toHaveValue('144');
    type(await field('Songwriter'), 'Someone');
    await save();
    expect(editing.save.mock.calls[0][2]).toEqual({ artist: 'Someone' });
  });

  it('adds a theme on Enter, comma and when it is picked, not while a longer one is typed', async () => {
    mount('?song=1002&edit=1');
    const box = await field('Themes');
    const names = () => Array.from(document.querySelectorAll('.sg-tag'), (el) => el.textContent);
    const typed = (value: string, inputType?: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, value);
      fireEvent(box, new InputEvent('input', { bubbles: true, inputType }));
    };
    typed('Joy', 'insertText');
    expect(names()).toEqual(['Hope']);
    typed('Joyful', 'insertText');
    fireEvent.keyDown(box, { key: 'Enter' });
    typed('New one, Hope,', 'insertText');
    typed('Trust', 'insertReplacementText');
    expect(names()).toEqual(['Hope', 'Joyful', 'New one', 'Trust']);
    expect(box).toHaveValue('');
    fireEvent.click(button('Remove Joyful'));
    expect(names()).toEqual(['Hope', 'New one', 'Trust']);
    expect(button('Remove New one')).toHaveFocus();
  });

  it('moves and removes a section with its menu, and the focus goes along', async () => {
    mount('?song=1002&edit=1');
    await field('Title');
    const names = () => screen.getAllByLabelText<HTMLInputElement>(/^Name of section/).map((el) => el.value);
    const act1 = (section: string, item: string) => {
      fireEvent.click(button('More for ' + section));
      fireEvent.click(screen.getByRole('menuitem', { name: item }));
    };
    act1('Chorus', 'Move up');
    expect(names()).toEqual(['Chorus', 'Verse 1', 'Verse 2', 'Bridge']);
    expect(button('More for Chorus')).toHaveFocus();
    act1('Bridge', 'Remove');
    expect(names()).toEqual(['Chorus', 'Verse 1', 'Verse 2']);
    expect(button('More for Verse 2')).toHaveFocus();
    fireEvent.click(button('Add a section'));
    expect(names()[3]).toBe('Verse 3');
  });

  it('leaves a section with words alone when a whole song is pasted into it', async () => {
    mount('?song=1002&edit=1');
    const words = await field('Words of Verse 1');
    const before = words.value;
    expect(paste(words, 'Verse 1\nLine a\nChorus\nLine c')).toBe(true);
    expect(screen.getAllByLabelText(/^Words of/)).toHaveLength(4);
    expect(words).toHaveValue(before);
  });

  it('adds, corrects and removes links, with an error at the box that is wrong', async () => {
    const { editing } = mount('?song=1001&edit=1');
    await field('Title');
    expect(screen.getAllByLabelText(/^Address of link/)).toHaveLength(2);
    fireEvent.click(button('Add a link'));
    type(await field('Name of link 3'), 'Lead sheet');
    type(await field('Address of link 3'), 'files.example/lead.pdf');
    await save();
    const wrong = await field('Address of link 3');
    expect(wrong).toHaveAccessibleDescription('Start the link with https://');
    expect(wrong).toBeInvalid();
    await waitFor(() => expect(wrong).toHaveFocus());
    expect(editing.save).not.toHaveBeenCalled();
    type(wrong, 'https://files.example/lead.pdf');
    fireEvent.click(button('Remove Vocal parts'));
    await save();
    expect(editing.save.mock.calls[0][2]).toEqual({
      sheets: [
        { label: 'Chord chart', url: 'https://files.example/chart-0.pdf' },
        { label: 'Lead sheet', url: 'https://files.example/lead.pdf' },
      ],
    });
  });

  it('saves a renamed section that has no words, and not one that was only offered', async () => {
    const song = { ...fixtureForm(1002)!, sections: [{ title: 'Instrumental', content: '' }] };
    const { editing } = mount('?song=1002&edit=1', { over: { form: async () => ({ ok: true, form: song }) } });
    type(await field('Name of section 1'), 'Interlude');
    fireEvent.click(button('Add a section'));
    await save();
    expect(editing.save.mock.calls[0][2]).toEqual({ sections: [{ title: 'Interlude', content: '' }] });
  });

  it('does not save a link that is in the list already', async () => {
    const { editing } = mount('?song=1001&edit=1');
    await field('Title');
    fireEvent.click(button('Add a link'));
    type(await field('Name of link 3'), 'Copy');
    type(await field('Address of link 3'), 'https://files.example/chart-0.pdf');
    await save();
    expect(await field('Address of link 3')).toHaveAccessibleDescription('This link is already in the list.');
    expect(editing.save).not.toHaveBeenCalled();
  });

  it('says a song that could not be read, and reads it again', async () => {
    const answers: SongFormAnswer[] = [{ ok: false, error: 'no' }, { ok: true, form: fixtureForm(1002)! }];
    mount('?song=1002&edit=1', { over: { form: async () => answers.shift()! } });
    expect(await screen.findByText('Could not load this song.')).toBeInTheDocument();
    fireEvent.click(button('Try again'));
    expect(await field('Title')).toHaveValue('Anchor Deep');
  });
});

describe('the Artist, the band or performer (issue 804)', () => {
  const performers = () => Array.from(document.querySelectorAll('.sg-perf'), (el) => el.textContent);

  it('stands under the title and in the song, only where a song has one, and Find finds it', async () => {
    mount('');
    await waitFor(() => expect(titles()).toHaveLength(35));
    expect(performers()).toHaveLength(3);
    cleanup();
    mount('?find=tidewater');
    await waitFor(() => expect(titles()).toEqual(['All My Days', 'Bright Morning']));
    fireEvent.click(button('All My Days'));
    await waitFor(() => expect(facts()).toContain('ArtistTidewater Worship'));
    cleanup();
    mount('?song=1002');
    await waitFor(() => expect(facts()).toContain('Original keyD'));
    expect(facts()).not.toContain('Artist');
  });

  it('is a field of its own beside Songwriter, empty at first, and is saved and cleared alone', async () => {
    const { editing } = mount('?song=1002&edit=1');
    const artist = await screen.findByLabelText<HTMLInputElement>(/^Artist/);
    expect(artist).toHaveValue('');
    expect(await field('Songwriter')).toHaveValue('Northfield Collective');
    type(artist, 'Tidewater Worship');
    await save();
    expect(editing.save).toHaveBeenLastCalledWith(1002, { performer: '' }, { performer: 'Tidewater Worship' });
    await waitFor(() => expect(facts()).toContain('ArtistTidewater Worship'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type(await screen.findByLabelText(/^Artist/), '');
    await save();
    await waitFor(() => expect(facts()).not.toContain('Artist'));
  });
});
