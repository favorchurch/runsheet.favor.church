'use client';

import type { Tutorial, TutorialAudience, TutorialChapter } from '@/lib/v3/tutorials/manifest';
import { VOLUNTEER } from '@/v3/roster/fixtures';
import '@/v3/roster/leader/leader.css';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { TutorialsScreen } from '@/v3/tutorials/TutorialsScreen';
import '@/v3/tutorials/tutorials.css';

/** Placeholder lengths and no files: the screen before any video exists. */
const files = (id: string) => ({ hd: `${id}-1080.mp4`, sd: `${id}-720.mp4`, captions: `${id}.vtt`, poster: `${id}.jpg` });

function tutorial(audience: TutorialAudience, title: string, summary: string, rows: [string, string, number, boolean?][]): Tutorial {
  let start = 0;
  const chapters = rows.map(([name, about, seconds, phone = false], i): TutorialChapter => {
    const id = `${audience}-${i + 1}`;
    const chapter = { id, title: name, summary: about, start, seconds, phone, files: files(id) };
    start += seconds;
    return chapter;
  });
  return { audience, title, summary, seconds: start, files: files(audience), slides: `${audience}.pdf`, chapters };
}

export const SAMPLE_TUTORIALS: Tutorial[] = [
  tutorial('follow', 'Follow the runsheet', 'See what happens in a service, and when you serve.', [
    ['Sign in and find your way', 'Sign in with Rock, and the four places to go.', 62, true],
    ['Your next service day', 'What Home shows before and during a service.', 48],
    ['Say yes or no to serving', 'Accept, decline, or change your answer.', 104, true],
  ]),
  tutorial('roster', 'Roster your team', 'Fill every spot, and fix clashes early.', [
    ['What leaders see', 'Team grid and Member schedule.', 55, true],
    ['Assign someone', 'Fill an open spot, or undo it.', 71],
  ]),
  tutorial('edit', 'Build and edit a runsheet', 'From a template to a live Sunday.', [
    ['Who can edit', 'How access comes from your teams in Rock.', 58],
    ['Create a service', 'Start from a template, one date or many.', 93],
  ]),
];

const POSTER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 9'/%3E";

function Screen({ tutorials, openChapter }: { tutorials: Tutorial[]; openChapter?: string }) {
  return (
    <AppShell user={VOLUNTEER} current={null} connectAi tutorials>
      <TutorialsScreen tutorials={tutorials} openChapter={openChapter} hrefOf={() => POSTER} />
    </AppShell>
  );
}

export const TutorialsEditor = () => <Screen tutorials={SAMPLE_TUTORIALS} />;
export const TutorialsVolunteer = () => <Screen tutorials={SAMPLE_TUTORIALS.slice(0, 1)} />;
export const TutorialsClip = () => <Screen tutorials={SAMPLE_TUTORIALS} openChapter="follow-3" />;
export const TutorialsNone = () => <Screen tutorials={[]} />;
