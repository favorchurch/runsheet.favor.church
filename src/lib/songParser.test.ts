import { parseRockSongContent, extractYouTubeVideoId, extractYouTubeUrl } from './songParser';

describe('parseRockSongContent', () => {
  it('parses structured metadata and sections correctly', () => {
    const mockContent = `**Key:** Eb
**Artist:** Bethel Music & Brandon Lake
**BPM:** 72
**Time Signature:** 4/4
**CCLI:** 7137792
**Themes:** Praise, Gratitude, Worship
---
## Verse 1
I love You, Lord
For Your mercy never fails me

## Chorus
All my life You have been faithful
All my life You have been so, so good

## Sheet Music
[Chord Chart (PDF)](https://rock.favor.church/GetFile.ashx?guid=123)
[Lead Sheet](https://rock.favor.church/GetFile.ashx?guid=456)
`;

    const result = parseRockSongContent({
      Id: 101,
      Title: 'Goodness of God (Bethel Music)',
      Content: mockContent,
    });

    expect(result.id).toBe(101);
    expect(result.cleanTitle).toBe('Goodness of God');
    expect(result.artist).toBe('Bethel Music & Brandon Lake');
    expect(result.key).toBe('Eb');
    expect(result.bpm).toBe('72');
    expect(result.timeSignature).toBe('4/4');
    expect(result.ccli).toBe('7137792');
    expect(result.themes).toBe('Praise, Gratitude, Worship');
    expect(result.rockUrl).toBe('https://rock.favor.church/ContentChannelItem/101');
    expect(result.sheetMusicLinks).toHaveLength(2);
    expect(result.sheetMusicLinks[0]).toEqual({
      label: 'Chord Chart (PDF)',
      url: 'https://rock.favor.church/GetFile.ashx?guid=123',
    });
    expect(result.sections).toHaveLength(2);
    expect(result.sections[0].title).toBe('Verse 1');
    expect(result.sections[1].title).toBe('Chorus');
    expect(result.sections[1].isChorus).toBe(true);
  });

  it('detects and parses YouTube video URLs in sections', () => {
    const mockContent = `## Verse 1
Here is my song

## YouTube
https://www.youtube.com/watch?v=Ij-OyBWfwpQ&list=RDIj-OyBWfwpQ&start_radio=1
`;

    const result = parseRockSongContent({
      Id: 303,
      Title: 'Testify',
      Content: mockContent,
    });

    expect(result.sections).toHaveLength(2);
    expect(result.sections[1].title).toBe('YouTube');
    expect(result.sections[1].youtubeVideoId).toBe('Ij-OyBWfwpQ');
    expect(result.sections[1].youtubeUrl).toContain('youtube.com/watch?v=Ij-OyBWfwpQ');
    expect(result.youtubeVideoId).toBe('Ij-OyBWfwpQ');
  });

  it('detects and parses YouTube video URLs in top-level metadata', () => {
    const mockContent = `**YouTube:** https://youtu.be/shortsVid123
---
## Verse 1
Here is my song
`;

    const result = parseRockSongContent({
      Id: 404,
      Title: 'Short Song',
      Content: mockContent,
    });

    expect(result.youtubeVideoId).toBe('shortsVid123');
    expect(result.youtubeUrl).toBe('https://youtu.be/shortsVid123');
  });

  it('normalizes top-level and section YouTube URLs', () => {
    const result = parseRockSongContent({
      Id: 1, Title: 'Song',
      Content: '**YouTube:** HTTPS://YOUTUBE.COM/watch?v=abc\n---\n## Video\nHTTPS://YOUTUBE.COM/watch?v=xyz',
    });
    expect(result.youtubeUrl).toBe('https://youtube.com/watch?v=abc');
    expect(result.sections[0].youtubeUrl).toBe('https://youtube.com/watch?v=xyz');
  });

  it.each(['top content', 'sheet music section'])('only returns normalized web links from %s', (location) => {
    const links = `[Chord chart](javascript:alert(1))
[Lead sheet](JaVaScRiPt:alert(1))
[x.pdf](data:text/html;base64,PHNjcmlwdD4=)
[Sheet](vbscript:msgbox(1))
[Sheet](https://a.example/x" onmouseover="alert(1))
[PDF](https://EXAMPLE.com/a.pdf)`;
    const content = location === 'sheet music section' ? `Intro\n\n## Sheet Music\n${links}` : links;
    const result = parseRockSongContent({ Id: 1, Title: 'Song', Content: content });
    expect(result.sheetMusicLinks).toContainEqual({ label: 'PDF', url: 'https://example.com/a.pdf' });
    for (const { url } of result.sheetMusicLinks) {
      expect(new URL(url).protocol).toMatch(/^https?:$/);
      expect(url).not.toContain('"');
    }
    expect(result.sheetMusicLinks).toHaveLength(2);
  });

  it('handles empty or missing content gracefully', () => {
    const result = parseRockSongContent({
      Id: 202,
      Title: 'Simple Song',
      Content: null,
    });

    expect(result.id).toBe(202);
    expect(result.cleanTitle).toBe('Simple Song');
    expect(result.artist).toBeUndefined();
    expect(result.sheetMusicLinks).toEqual([]);
    expect(result.sections).toEqual([]);
  });
});

describe('the one rule for a video', () => {
  const HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'];
  const PATHS = ['watch?v=madeUpVid01', 'watch?list=a&v=madeUpVid01', 'embed/madeUpVid01', 'shorts/madeUpVid01', 'live/madeUpVid01', 'v/madeUpVid01'];
  const VIDEOS = [
    ...HOSTS.flatMap((host) => PATHS.map((path) => `https://${host}/${path}`)),
    'https://youtu.be/madeUpVid01',
    'youtube.com/watch?v=madeUpVid01',
  ];

  it.each(VIDEOS)('reads %s', (url) => {
    expect(extractYouTubeVideoId(url)).toBe('madeUpVid01');
    const song = parseRockSongContent({ Id: 1, Title: 'x', Content: `## YouTube\n${url}` });
    expect(song.youtubeVideoId).toBe('madeUpVid01');
  });

  it.each([
    'https://www.youtube.com/@somechannel',
    'https://www.youtube.com/channel/UCmadeUp',
    'https://www.youtube.com/user/someone',
    'https://www.youtube.com/c/someone/videos',
    'https://www.youtube.com/playlist?list=PLmadeUp',
    'https://www.youtube.com/embed/videoseries?list=PLmadeUp',
    'https://www.youtube.com/embed/live_stream?channel=UCmadeUp',
    'https://notyoutube.com/watch?v=madeUpVid01',
    'https://files.example/youtube.com/watch?v=madeUpVid01',
    'https://gaming.youtube.com/watch?v=madeUpVid01',
  ])('reads no video in %s', (url) => {
    expect(extractYouTubeVideoId(url)).toBeNull();
    const song = parseRockSongContent({ Id: 1, Title: 'x', Content: `## YouTube\n${url}` });
    expect(song.youtubeVideoId).toBeUndefined();
    expect(song.youtubeUrl).toBeUndefined();
  });

  it.each([
    ['youtube.com/watch?v=madeUpVid01', 'https://www.youtube.com/watch?v=madeUpVid01'],
    ['see https://youtu.be/madeUpVid01.', 'https://youtu.be/madeUpVid01'],
    ['https://www.youtube.com/watch/?v=madeUpVid01', 'https://www.youtube.com/watch/?v=madeUpVid01'],
  ])('gives an https address for %s', (text, url) => {
    expect(parseRockSongContent({ Id: 1, Title: 'x', Content: `## YouTube\n${text}` }).youtubeUrl).toBe(url);
  });

  it('passes over a channel to the video after it', () => {
    const content = '## YouTube\nhttps://www.youtube.com/@somechannel\nhttps://youtu.be/madeUpVid01';
    expect(parseRockSongContent({ Id: 1, Title: 'x', Content: content }).youtubeUrl).toBe('https://youtu.be/madeUpVid01');
  });

  it('takes the video section before a link pasted in the lyrics', () => {
    const content = '## Verse 1\nhttps://youtu.be/pastedVid01\n## YouTube\nhttps://youtu.be/madeUpVid01';
    expect(parseRockSongContent({ Id: 1, Title: 'x', Content: content }).youtubeUrl).toBe('https://youtu.be/madeUpVid01');
  });
});

describe('files of a song', () => {
  it('keeps the order of the files section, with brackets in names and addresses', () => {
    const content = '## Sheet Music\n- [Bass part](https://files.example/bass)\n- [Chord Chart (A)](https://files.example/a_(2).pdf)';
    expect(parseRockSongContent({ Id: 1, Title: 'x', Content: content }).sheetMusicLinks).toEqual([
      { label: 'Bass part', url: 'https://files.example/bass' },
      { label: 'Chord Chart (A)', url: 'https://files.example/a_(2).pdf' },
    ]);
  });
});

describe('extractYouTubeVideoId and extractYouTubeUrl', () => {
  it('extracts video ID from standard and non-standard youtube URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=Ij-OyBWfwpQ')).toBe('Ij-OyBWfwpQ');
    expect(extractYouTubeVideoId('https://youtu.be/Ij-OyBWfwpQ')).toBe('Ij-OyBWfwpQ');
    expect(extractYouTubeVideoId('https://youtu.be/Ij-OyBWfwpQ?t=30')).toBe('Ij-OyBWfwpQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/Ij-OyBWfwpQ')).toBe('Ij-OyBWfwpQ');
    expect(extractYouTubeVideoId('https://music.youtube.com/watch?v=Ij-OyBWfwpQ&list=123')).toBe('Ij-OyBWfwpQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/Ij-OyBWfwpQ')).toBe('Ij-OyBWfwpQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/Ij-OyBWfwpQ')).toBe('Ij-OyBWfwpQ');
  });

  it('extracts full YouTube URL from text and markdown links', () => {
    expect(extractYouTubeUrl('Check this out: https://www.youtube.com/watch?v=Ij-OyBWfwpQ&start_radio=1')).toContain(
      'youtube.com/watch?v=Ij-OyBWfwpQ'
    );
    expect(extractYouTubeUrl('[Video Link](https://www.youtube.com/watch?v=Ij-OyBWfwpQ)')).toBe(
      'https://www.youtube.com/watch?v=Ij-OyBWfwpQ'
    );
  });

  it('returns null for non-youtube URLs', () => {
    expect(extractYouTubeVideoId('https://google.com')).toBeNull();
    expect(extractYouTubeVideoId('')).toBeNull();
    expect(extractYouTubeUrl('https://google.com')).toBeNull();
  });

  it('fails open on unparseable YouTube URLs without crashing', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/user/channelname')).toBeNull();
    expect(extractYouTubeUrl('https://www.youtube.com/user/channelname')).toBe('https://www.youtube.com/user/channelname');
  });

  it('reads the note under a fact, above the line, as the version of the song', () => {
    const content = '**Artist:** Harbor Street\n(based on the recording by Northfield Choir)\n**Key:** A\n\n---\n\n## Chorus\nSing\n(sing again)';
    expect(parseRockSongContent({ Id: 1, Title: 'Lantern', Content: content }).versionNote).toBe('(based on the recording by Northfield Choir)');
  });

  it.each([
    ['a sung echo in the lyrics', '**Key:** A\n---\n(sing again)'],
    ['a line under a fact when nothing ends the facts', '**Key:** A\n(sing again)'],
  ])('does not take %s for a version', (_what, content) => {
    expect(parseRockSongContent({ Id: 1, Title: 'Lantern', Content: content }).versionNote).toBeUndefined();
  });
});
