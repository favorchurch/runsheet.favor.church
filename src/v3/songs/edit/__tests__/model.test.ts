import { emptySong, type EditableSong } from '@/lib/v3/songs/edit';
import { checkDraft, choiceText, draftText, fromDraft, namesOf, newRow, offeredSection, splitLyrics, toDraft } from '../model';

const song = (over: Partial<EditableSong> = {}): EditableSong => ({ ...emptySong(), title: 'Made Up', ...over });

describe('a pasted song', () => {
  it('splits at Verse, Chorus and Bridge lines, however they are written', () => {
    expect(splitLyrics('Verse 1\r\nLine a\r\nLine b\r\n\r\n[CHORUS]:\r\nLine c\r\n\r\nbridge\r\nLine d', 'Verse 1')).toEqual([
      { title: 'Verse 1', content: 'Line a\nLine b' },
      { title: 'Chorus', content: 'Line c' },
      { title: 'Bridge', content: 'Line d' },
    ]);
  });

  it('keeps the words before the first such line', () => {
    expect(splitLyrics('Spoken\nChorus\nLine c\nBridge\nLine d', 'Verse 1')?.[0]).toEqual({ title: 'Verse 1', content: 'Spoken' });
  });

  it('leaves a text with fewer than two such lines alone', () => {
    expect(splitLyrics('Chorus\nLine c', 'Verse 1')).toBeNull();
    expect(splitLyrics('The bridge is long\nA chorus of birds', 'Verse 1')).toBeNull();
  });
});

describe('the draft', () => {
  it('gives a song without lyrics a Verse 1 to type in, which is not saved empty', () => {
    const draft = toDraft(song());
    expect(draft.sections).toMatchObject([{ title: 'Verse 1', content: '' }]);
    expect(fromDraft(draft).sections).toEqual([]);
    expect(draftText(draft)).toBe(draftText(toDraft(song())));
  });

  it('saves an empty section that the person named or the song had, also renamed', () => {
    const draft = toDraft(song({ sections: [{ title: 'Instrumental', content: '' }] }));
    draft.sections[0].title = 'Interlude';
    draft.sections.push(offeredSection('Bridge'), { ...offeredSection('Tag'), title: 'Outro' }, newRow({ title: 'Chorus', content: '' }));
    expect(fromDraft(draft).sections.map((section) => section.title)).toEqual(['Interlude', 'Outro', 'Chorus']);
  });
});

describe('where an error stands', () => {
  it('puts each at its field, and each link at its own row and box', () => {
    const base = song({ sheets: [{ label: 'Old', url: 'http://files.example/old.pdf' }] });
    const draft = toDraft({ ...base, title: ' ', bpm: '7200', ccli: '12a', youtubeUrl: 'youtube.example/x' });
    draft.sheets.push({ id: 'a', label: 'Chart', url: 'files.example/a' }, { id: 'b', label: '', url: 'https://files.example/b.pdf' });
    const { fields, rows } = checkDraft(draft, base, false);
    expect(fields).toEqual({ title: 'Give the song a title.', bpm: 'A number from 30 to 300.', ccli: 'Digits only.', youtubeUrl: 'Start the link with https://' });
    expect(rows).toEqual({ a: { at: 'value', error: 'Start the link with https://' }, b: { at: 'name', error: 'Give every file a name.' } });
  });

  it('points at the name of a link that has neither a name nor an address', () => {
    const draft = toDraft(song());
    draft.sheets.push({ id: 'empty', label: '', url: '' });
    expect(checkDraft(draft, song(), false).rows).toEqual({ empty: { at: 'name', error: 'Give every file a name.' } });
  });

  it('says that an address is in the list already, where one of the two would be lost', () => {
    const base = song({ sheets: [{ label: 'Chart', url: 'https://files.example/a.pdf' }] });
    const draft = toDraft(base);
    draft.sheets.push({ id: 'twice', label: 'Vocals', url: 'https://files.example/a.pdf ' });
    expect(checkDraft(draft, base, false).rows).toEqual({ twice: { at: 'value', error: 'This link is already in the list.' } });
  });

  it('finds the section, and whether its name or its words are wrong', () => {
    const base = song({ sections: [{ title: 'Verse 1', content: 'One' }] });
    const words = toDraft(base);
    words.sections.push({ id: 'w', title: 'Chorus', content: '## Two' });
    expect(checkDraft(words, base, false).rows.w.at).toBe('value');
    const name = toDraft(base);
    name.sections.push({ id: 'n', title: '', content: 'Two' });
    expect(checkDraft(name, base, false).rows.n.at).toBe('name');
  });

  it('checks a new song whole and lets a stored value outside the lists be', () => {
    expect(checkDraft(toDraft(emptySong()), emptySong(), true).fields).toEqual({ title: 'Give the song a title.' });
    const odd = song({ key: 'H', time: '144', bpm: 'slow' });
    expect(checkDraft(toDraft({ ...odd, artist: 'Someone' }), odd, false)).toEqual({ fields: {}, rows: {} });
  });
});

describe('the words of a choice', () => {
  it('names the details in a sentence', () => {
    expect(namesOf(['key'])).toBe('the original key');
    expect(namesOf(['title', 'bpm', 'sections'])).toBe('the title, the BPM and the lyrics');
  });

  it('shows a value, or that there is none, and of lyrics only what differs', () => {
    expect(choiceText('key', { key: 'A' }, { key: '' })).toBe('Original key A');
    expect(choiceText('bpm', { bpm: '' }, { bpm: '90' })).toBe('BPM not set');
    expect(choiceText('themes', { themes: ['Joy', 'Hope'] }, { themes: [] })).toBe('Themes Joy, Hope');
    const verse = { title: 'Verse 1', content: 'Same' };
    expect(choiceText('sections', { sections: [verse, { title: 'Chorus', content: 'Mine' }] }, { sections: [verse, { title: 'Chorus', content: 'Theirs' }] })).toBe('Lyrics\nChorus\nMine');
    expect(choiceText('sections', { sections: [] }, { sections: [verse] })).toBe('Lyrics not set');
  });
});
