import { eventKey, plannedEndInstant, type GlobalEventView, type GlobalListData } from '../global/model';

/** Plain data for the Global fixtures and tests (no stylesheets, so Jest can load it). */
const SCHEDULE_ID = 9001;
export const GLOBAL_EVENT_KEY = eventKey(SCHEDULE_ID, '2027-01-20');

/** Global Prayer Night, Wed 20 Jan 2027, 6PM to 6:30PM in Manila. */
export function globalEvent(over: Partial<GlobalEventView> = {}): GlobalEventView {
  return {
    scheduleId: SCHEDULE_ID,
    scheduleName: 'Global Prayer Night',
    manilaDate: '2027-01-20',
    manilaTime24: '18:00:00',
    manilaTimeLabel: '6PM',
    manilaEndTime24: '18:30',
    categoryName: 'One-off Events',
    guid: 'a1b2c3d4-0000-8000-8000-000000000001',
    runsheetId: null,
    runsheetTitle: null,
    createdBy: null,
    canEdit: false,
    youServe: false,
    ...over,
  };
}

/** The same event once its runsheet exists: six activities, ending 6:30PM Manila. */
export const createdEvent = (over: Partial<GlobalEventView> = {}) =>
  globalEvent({
    runsheetId: 7001,
    runsheetTitle: 'Global Prayer Night // January 20, 2027 // 6PM',
    createdBy: 'Mara Santos',
    activityCount: 6,
    plannedEnd: plannedEndInstant('2027-01-20', '18:00:00', 30),
    ...over,
  });

export const TEMPLATES: GlobalListData['templates'] = [
  {
    campus: 'MNL',
    templates: [
      { id: 901, name: 'Sunday Service', type: 'sunday', isDefault: true },
      { id: 902, name: 'Youth Night', type: 'youth', isDefault: false },
    ],
  },
  { campus: 'BNE', templates: [{ id: 903, name: 'Sunday Service', type: 'sunday', isDefault: true }] },
];

