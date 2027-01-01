/** What the edit form and the server share about a song: its model, the checks and the writing of a change. */
export { applySongEdit } from './apply';
export { checkSong, type SongErrors } from './check';
export {
  asSongChanges,
  changedDetails,
  editableSong,
  emptySong,
  normalizeSong,
  sameDetail,
  SONG_DETAILS,
  type EditableSection,
  type EditableSong,
  type SongChanges,
  type SongDetail,
} from './model';
