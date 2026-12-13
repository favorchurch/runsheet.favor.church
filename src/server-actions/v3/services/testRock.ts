/** Rock fixtures shared by the T6 server-action tests. */
export const CATEGORY_TREE = [
  [50, null], [302, 50], [303, 50], [304, 50], [416, 302],
  [171, null], [305, 171], [306, 171], [307, 171], [483, 305], [481, 305],
  [475, null], [479, 475], [478, 475], [480, 475],
  [470, null], [472, 470], [471, 470], [473, 470],
].map(([Id, ParentCategoryId]) => ({ Id, ParentCategoryId }));

/** Weekly on Sundays from 6 Dec 2026, 9:00 to 10:30. */
export const SUNDAY_9AM = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261206T090000\r\nDTEND:20261206T103000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR';
/** Weekly on Saturdays from 5 Dec 2026, 17:00. */
export const SATURDAY_5PM = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261205T170000\r\nDTEND:20261205T183000\r\nRRULE:FREQ=WEEKLY;BYDAY=SA\r\nEND:VEVENT\r\nEND:VCALENDAR';
