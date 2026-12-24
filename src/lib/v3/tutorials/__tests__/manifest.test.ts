import { clockLabel, tutorialKeys, TUTORIALS, tutorialsFor, type Tutorial } from '../manifest';

const files = (id: string) => ({ hd: `${id}.hd`, sd: `${id}.sd`, captions: `${id}.vtt`, poster: `${id}.jpg` });
const make = (audience: Tutorial['audience']): Tutorial => ({
  audience, title: audience, summary: '', seconds: 1, files: files(audience), slides: `${audience}.pdf`,
  chapters: [{ id: `${audience}-1`, title: '', summary: '', start: 0, seconds: 1, phone: false, files: files(`${audience}-1`) }],
});
const ALL = [make('follow'), make('roster'), make('edit')];

describe('tutorials manifest', () => {
  it.each([
    [{ roster: false, edit: false }, ['follow']],
    [{ roster: true, edit: false }, ['follow', 'roster']],
    [{ roster: false, edit: true }, ['follow', 'edit']],
    [{ roster: true, edit: true }, ['follow', 'roster', 'edit']],
  ])('gives %j the tutorials %j', (can, audiences) => {
    expect(tutorialsFor(can, ALL).map(({ audience }) => audience)).toEqual(audiences);
  });

  it('names every file once, clips and slides included', () => {
    const keys = tutorialKeys([make('follow')]);
    expect([...keys].sort()).toEqual(['follow-1.hd', 'follow-1.jpg', 'follow-1.sd', 'follow-1.vtt', 'follow.hd', 'follow.jpg', 'follow.pdf', 'follow.sd', 'follow.vtt']);
  });

  it('writes lengths as minutes and seconds', () => {
    expect([clockLabel(0), clockLabel(65), clockLabel(119.6), clockLabel(1020)]).toEqual(['0:00', '1:05', '2:00', '17:00']);
  });

  it('keeps every key in the committed manifest under a version folder', () => {
    for (const key of tutorialKeys(TUTORIALS)) expect(key).toMatch(/^runsheet\/v\d+\/[a-z0-9-]+\.(mp4|vtt|jpg|pdf)$/);
  });
});
