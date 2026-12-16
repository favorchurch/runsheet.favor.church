/** Session shapes for the T6 tests. Identity comes from the single campus in scope. */
/** A campus planner: staff or a leader, so on the team side of Kids and Grow runsheets there. */
export const editorOf = (campus: string) => ({
  rolesMap: { editor: ['1'] },
  access: { campusIds: [], runsheetCampuses: [campus], runsheetEditCampuses: [campus], teamRunsheetCampuses: [campus] },
});
/** A plain Ministry Team member of any team: sees the campus, but not its Kids or Grow runsheets. */
export const viewerOf = (campus: string) => ({
  rolesMap: { viewer: ['1'] },
  access: { campusIds: [], runsheetCampuses: [campus], runsheetEditCampuses: [] },
});
export const globalEditor = {
  rolesMap: { editor: ['1'] },
  access: { campusIds: [], runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] },
};
/** A member of the campus Kids Ministry Team: Kids runsheets there, nothing else team-only. */
export const kidsTeamOf = (campus: string) => ({
  rolesMap: { viewer: ['19098'] },
  access: { campusIds: [], runsheetCampuses: [campus], runsheetEditCampuses: [], kidsTeamCampuses: [campus] },
});
/** A plain member of the MNL Grow Team: Grow runsheets there, view only, nothing else team-only. */
export const growTeamOf = (campus: string) => ({
  rolesMap: { viewer: ['19108'] },
  access: { campusIds: [], runsheetCampuses: [campus], runsheetEditCampuses: [], growTeamCampuses: [campus] },
});
export const growEditor = {
  rolesMap: { growEditor: ['19108'] },
  access: { campusIds: [], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
};
export const rosteredVolunteer = (keys: string[]) => ({
  rolesMap: { rosteredViewer: keys },
  access: { campusIds: [], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
});
