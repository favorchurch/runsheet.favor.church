'use client';

import { DevicePhoneMobileIcon, DocumentArrowDownIcon, PlayIcon } from '@heroicons/react/24/outline';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { clockLabel, tutorialMediaHref, type Tutorial, type TutorialAudience, type TutorialFiles } from '@/lib/v3/tutorials/manifest';
import { NARROW_MAX_WIDTH } from '@/v3/live-edit/useViewport';
import { PageHeader } from '@/v3/shell/PageHeader';
import { SegmentedSwitch } from '@/v3/ui';

const TABS: Record<TutorialAudience, string> = { follow: 'For everyone', roster: 'For team leaders', edit: 'For editors' };

type Mode = 'full' | 'clips';
const MODES: { value: Mode; label: string }[] = [
  { value: 'full', label: 'Full video' },
  { value: 'clips', label: 'Short clips' },
];

export interface TutorialsScreenProps {
  tutorials: Tutorial[];
  /** A chapter id from the address: its clip opens first. */
  openChapter?: string;
}

/** Tutorials: one player, and the chapters beside it (under it on a phone). Subtitles are on until switched off in the player. */
export function TutorialsScreen({ tutorials, openChapter }: TutorialsScreenProps) {
  const asked = tutorials.find(({ chapters }) => chapters.some(({ id }) => id === openChapter));
  // The last one is for what the person can do most: an editor's own tutorial opens before the one for everyone.
  const [audience, setAudience] = useState<TutorialAudience | undefined>((asked ?? tutorials[tutorials.length - 1])?.audience);
  const [mode, setMode] = useState<Mode>(asked ? 'clips' : 'full');
  const [chapterId, setChapterId] = useState<string | null>(asked && openChapter ? openChapter : null);
  const [phoneOnly, setPhoneOnly] = useState(false);
  const player = useRef<HTMLVideoElement>(null);

  const tutorial = tutorials.find((item) => item.audience === audience);
  if (!tutorial) {
    return (
      <>
        <PageHeader title="Tutorials" />
        <div className="v3-page v3-tut">
          <p className="v3-tut-none">No tutorials yet. Check back soon.</p>
        </div>
      </>
    );
  }

  const chapter = tutorial.chapters.find(({ id }) => id === chapterId) ?? tutorial.chapters[0];
  const showing: { files: TutorialFiles; title: string } = mode === 'full' ? tutorial : chapter;
  const chapters = phoneOnly ? tutorial.chapters.filter(({ phone }) => phone) : tutorial.chapters;

  const pick = (id: string) => {
    // Another clip is another element. It has to be there before this tap ends, or a phone refuses to play it with sound.
    flushSync(() => setChapterId(id));
    const video = player.current;
    if (!video) return;
    const start = tutorial.chapters.find((item) => item.id === id)?.start;
    if (mode === 'full' && start !== undefined) video.currentTime = start;
    // When a browser still refuses, the video waits with its play button.
    void video.play()?.catch(() => undefined);
  };

  return (
    <>
      <PageHeader title="Tutorials" sub="Practice data. The people are made up." />
      <div className="v3-page v3-tut">
        {tutorials.length > 1 ? (
          <div className="v3-lr-tabs" role="group" aria-label="Who it is for">
            {tutorials.map((item) => (
              <button
                key={item.audience}
                type="button"
                aria-pressed={item.audience === audience}
                onClick={() => {
                  setAudience(item.audience);
                  setChapterId(null);
                }}
              >
                {TABS[item.audience]}
              </button>
            ))}
          </div>
        ) : null}
        <div className="v3-tut-cols">
          <section aria-label="Video">
            <video
              // A new file needs a new element: a playing video ignores changed sources.
              key={showing.files.hd}
              ref={player}
              className="v3-tut-video"
              controls
              playsInline
              preload="metadata"
              poster={tutorialMediaHref(showing.files.poster)}
              aria-label={showing.title}
            >
              <source media={`(max-width: ${NARROW_MAX_WIDTH}px)`} src={tutorialMediaHref(showing.files.sd)} type="video/mp4" />
              <source src={tutorialMediaHref(showing.files.hd)} type="video/mp4" />
              <track default kind="captions" srcLang="en" label="English" src={tutorialMediaHref(showing.files.captions)} />
            </video>
            <h2 className="v3-tut-title">{showing.title}</h2>
            <p className="v3-tut-sum">{mode === 'full' ? tutorial.summary : chapter.summary}</p>
            <a className="v3-btn" href={tutorialMediaHref(tutorial.slides)} target="_blank" rel="noreferrer">
              <DocumentArrowDownIcon aria-hidden="true" className="v3-ic" />
              Slides (PDF)
            </a>
          </section>
          <section aria-label="Chapters">
            <div className="v3-tut-tools">
              <SegmentedSwitch
                label="What to play"
                options={MODES}
                value={mode}
                onChange={(next) => {
                  setMode(next);
                  // The full video starts from the beginning again, so no chapter is the current one.
                  if (next === 'full') setChapterId(null);
                }}
              />
              <label className="v3-tut-phone">
                <input type="checkbox" checked={phoneOnly} onChange={(event) => setPhoneOnly(event.target.checked)} />
                Phone tips only
              </label>
            </div>
            <ol className="v3-tut-list">
              {chapters.map((item) => (
                <li key={item.id}>
                  <button type="button" className="v3-tut-row" aria-current={item.id === (mode === 'clips' ? chapter.id : chapterId) ? 'true' : undefined} onClick={() => pick(item.id)}>
                    <PlayIcon aria-hidden="true" className="v3-ic" />
                    <span className="v3-tut-text">
                      <span className="v3-tut-name">{item.title}</span>
                      <span className="v3-tut-about">{item.summary}</span>
                      {item.phone ? (
                        <span className="v3-tut-tip">
                          <DevicePhoneMobileIcon aria-hidden="true" className="v3-tut-tip-ic" />
                          Phone tips
                        </span>
                      ) : null}
                    </span>
                    <span className="v3-tut-time">{clockLabel(mode === 'full' ? item.start : item.seconds)}</span>
                  </button>
                </li>
              ))}
            </ol>
            {chapters.length ? null : <p className="v3-tut-none">No phone tips in this one.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
