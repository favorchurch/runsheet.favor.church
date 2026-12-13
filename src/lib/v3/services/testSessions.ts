/** Session shapes for the T6 tests. Identity comes from the single campus in scope. */
export const editorOf = (campus: string) => ({
  rolesMap: { editor: ['1'] },
  access: { campusIds: [], runsheetCampuses: [campus], runsheetEditCampuses: [campus] },
});
export const viewerOf = (campus: string) => ({
  rolesMap: { viewer: ['1'] },
  access: { campusIds: [], runsheetCampuses: [campus], runsheetEditCampuses: [] },
});
export const globalEditor = {
  rolesMap: { editor: ['1'] },
  access: { campusIds: [], runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] },
};
export const growEditor = {
  rolesMap: { growEditor: ['19108'] },
  access: { campusIds: [], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
};
export const rosteredVolunteer = (keys: string[]) => ({
  rolesMap: { rosteredViewer: keys },
  access: { campusIds: [], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
});
