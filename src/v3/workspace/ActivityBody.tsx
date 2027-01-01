'use client';

import {
  ArrowDownIcon,
  ArrowPathRoundedSquareIcon,
  ArrowUpIcon,
  ArrowsUpDownIcon,
  Bars3BottomLeftIcon,
  ClockIcon,
  DocumentDuplicateIcon,
  EllipsisHorizontalIcon,
  MusicalNoteIcon,
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { songDetailsName, useSongDetails } from '@/v3/actions/songDetails';
import { RichTextContent } from '@/components/runsheet/RichTextContent';
import { currentServiceKeys, KeyPicker } from '@/v3/songs/key';
import { isRichTextEmpty } from '@/lib/richText';
import { useId, type ReactNode } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { Button, cx, Menu, type MenuItem } from '@/v3/ui';
import { matchesTeamView, MC_TALKING_POINTS, type TeamView } from './model';
import type { WorkspaceChange, WorkspaceSong } from './types';

export interface ActivityEditControls {
  /** Present only when an editor is available. */
  onEdit?: () => void;
  onAddBelow: () => void;
  /** Old view parity (#309): a new activity just above this one. */
  onAddAbove: () => void;
  onMove: (direction: 'up' | 'down') => void;
  /** Starts the reordering state with this activity selected (14.5). Absent when there is nothing to reorder. */
  onReorder?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  isFirst: boolean;
  isLast: boolean;
  /** A structural change is in flight: the controls wait for it. */
  busy: boolean;
  /** Section headings (runsheet 255). Absent where the runsheet cannot hold them. */
  sections?: {
    onAddAbove: () => void;
    /** An activity. */
    onConvert?: () => void;
    /** A heading. */
    onTiming?: () => void;
    onToActivity?: () => void;
  };
}

/** More's section entries: Add section above on any row, then what this row can become. */
function sectionItems({ sections, busy }: ActivityEditControls): MenuItem[] {
  if (!sections) return [];
  const item = (id: string, label: string, Icon: typeof ClockIcon, onSelect: (() => void) | undefined): MenuItem[] =>
    onSelect ? [{ id, label, icon: <Icon aria-hidden="true" className="v3-ic" />, disabled: busy, onSelect }] : [];
  return [
    ...item('section-above', 'Add section above', Bars3BottomLeftIcon, sections.onAddAbove),
    ...item('timing', 'Section timing', ClockIcon, sections.onTiming),
    ...item('to-activity', 'Convert to activity', ArrowPathRoundedSquareIcon, sections.onToActivity),
    ...item('convert', 'Convert to section', ArrowPathRoundedSquareIcon, sections.onConvert),
  ];
}

export interface ActivityBodyKeyControl {
  songKeysEnabled: boolean;
  offline: boolean;
  onKeyChange: (nextKeys: string) => void;
  otherServiceOffer?: ReactNode;
}

/**
 * Expanded activity (SPEC "Service workspace"): detail as rich text, songs with key and BPM, team
 * notes as a fact list (the selected team's row tinted, the others muted), then the planner controls.
 * `edit` is passed only for people who may edit: nobody else gets the controls rendered.
 */
export function ActivityBody({
  activity,
  view,
  songs,
  change,
  edit,
  keyControl,
}: {
  activity: PlanActivity;
  view: TeamView;
  songs: readonly WorkspaceSong[];
  change?: WorkspaceChange;
  edit?: ActivityEditControls;
  keyControl?: ActivityBodyKeyControl;
}) {
  const openSong = useSongDetails();
  const ids = useId();
  const notes = activity.teamNotes.filter((note) => !isRichTextEmpty(note.value));
  const hasDetail = !isRichTextEmpty(activity.detail || '');
  const title = activity.titleText || 'Untitled activity';

  const empty = !hasDetail && songs.length === 0 && notes.length === 0;
  // As the dash of the closed row says: what the chosen team looks for is not here.
  const missing =
    empty || activity.section || view.id === 'all'
      ? null
      : view.id === 'platform'
        ? hasDetail ? null : MC_TALKING_POINTS
        : notes.some((note) => matchesTeamView(note.key, view)) ? null : `${view.label} note`;

  const current = currentServiceKeys(activity);
  const hasPlayedKey = current.text.length > 0;
  const showKeyControl = Boolean(edit && keyControl?.songKeysEnabled && activity.songItemId !== null);
  return (
    <>
      {change ? (
        <p className="v3-small v3-ws-chg-note">
          Changed {change.when}
          {change.by ? ` by ${change.by}` : ''}: {change.text}.
        </p>
      ) : null}
      {hasDetail ? (
        <div>
          <div className="v3-ws-lab">Detail</div>
          <RichTextContent value={activity.detail} className="v3-ws-prose" />
        </div>
      ) : null}
      {songs.length > 0 ? (
        <div>
          <div className="v3-ws-lab">Songs</div>
          <ul className="v3-ws-songs">
            {songs.map((song) => {
              const showOriginal = Boolean(song.key) && !hasPlayedKey;
              const playedLabel = !showKeyControl && current.source === 'stored' ? `Key ${current.text}` : '';
              const meta = [
                playedLabel,
                showOriginal ? `Original key ${song.key}` : '',
                song.bpm ? `${song.bpm} BPM` : '',
              ].filter(Boolean).join(' · ');
              const metaLine = meta ? <span id={`${ids}-${song.id}`} className="v3-ws-meta">{meta}</span> : null;
              return (
                <li key={song.id}>
                  {openSong ? (
                    <button
                      type="button"
                      className="v3-ws-song v3-ws-song-btn"
                      aria-label={songDetailsName(song.title)}
                      aria-describedby={meta ? `${ids}-${song.id}` : undefined}
                      onClick={() => openSong({ ...song, activityTitle: activity.titleText, songKeys: activity.songKeys })}
                    >
                      <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
                      <span className="v3-ws-trunc">{song.title}</span>
                      {metaLine}
                    </button>
                  ) : (
                    <span className="v3-ws-song">
                      <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
                      <span className="v3-ws-trunc">{song.title}</span>
                    </span>
                  )}
                  {showKeyControl && keyControl ? (
                    <KeyPicker
                      songKeys={activity.songKeys}
                      activityTitle={activity.titleText}
                      originalKey={song.key}
                      songTitle={song.title}
                      disabled={keyControl.offline}
                      onChange={keyControl.onKeyChange}
                      after={keyControl.otherServiceOffer}
                    />
                  ) : null}
                  {openSong ? null : metaLine}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {notes.length > 0 ? (
        <div>
          <div className="v3-ws-lab">Team notes</div>
          <dl className="v3-ws-team">
            {notes.map((note) => {
              const hit = matchesTeamView(note.key, view);
              const dim = view.id !== 'all' && !hit;
              return (
                <div key={note.key} className={cx(hit && 'v3-ws-hit', dim && 'v3-ws-dim')}>
                  <dt>{note.label}</dt>
                  <dd>
                    <RichTextContent value={note.value} />
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      ) : null}
      {missing ? <p className="v3-small v3-muted">No {missing}.</p> : null}
      {empty && !(activity.section && edit) ? (
        <p className="v3-muted">No details for this activity yet.</p>
      ) : null}
      {edit ? (
        <div className="v3-ws-acts">
          {edit.onEdit ? (
            <Button icon={<PencilSquareIcon aria-hidden="true" className="v3-ic" />} onClick={edit.onEdit}>
              Edit
            </Button>
          ) : null}
          <Button
            icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
            disabled={edit.busy}
            onClick={edit.onAddBelow}
          >
            Add below
          </Button>
          <Menu
            label={`More actions for ${title}`}
            triggerClassName="v3-btn v3-btn-icon v3-ws-more"
            trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />}
            viewportAnchored
            items={[
              {
                id: 'up',
                label: 'Move up',
                icon: <ArrowUpIcon aria-hidden="true" className="v3-ic" />,
                disabled: edit.isFirst || edit.busy,
                onSelect: () => edit.onMove('up'),
              },
              {
                id: 'down',
                label: 'Move down',
                icon: <ArrowDownIcon aria-hidden="true" className="v3-ic" />,
                disabled: edit.isLast || edit.busy,
                onSelect: () => edit.onMove('down'),
              },
              ...(edit.onReorder
                ? [
                    {
                      id: 'reorder',
                      label: 'Reorder activities',
                      icon: <ArrowsUpDownIcon aria-hidden="true" className="v3-ic" />,
                      disabled: edit.busy,
                      onSelect: edit.onReorder,
                    },
                  ]
                : []),
              {
                id: 'add-above',
                label: 'Add above',
                icon: <PlusIcon aria-hidden="true" className="v3-ic" />,
                disabled: edit.busy,
                onSelect: edit.onAddAbove,
              },
              ...sectionItems(edit),
              {
                id: 'duplicate',
                label: 'Duplicate',
                icon: <DocumentDuplicateIcon aria-hidden="true" className="v3-ic" />,
                disabled: edit.busy,
                onSelect: edit.onDuplicate,
              },
              {
                id: 'delete',
                label: 'Delete',
                icon: <TrashIcon aria-hidden="true" className="v3-ic" />,
                danger: true,
                separatorBefore: true,
                disabled: edit.busy,
                onSelect: edit.onDelete,
              },
            ]}
          />
        </div>
      ) : null}
    </>
  );
}
