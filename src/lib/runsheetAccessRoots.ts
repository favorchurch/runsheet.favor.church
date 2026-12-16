import type { RunsheetCampusCode } from './runsheetCampus';

/** Rock's per-campus organizational folders under Global Staff (Group Type 28). */
export const CAMPUS_ORG_UNIT_ROOT_IDS: Record<number, RunsheetCampusCode> = {
  32893: 'MNL',
  32898: 'BNE',
  32902: 'SEL',
};

/**
 * Each campus's Kids Ministry Team (Group Type 23): 19098 MNL Favor Kids Team,
 * 19103 BNE KIDS TEAM, 81535 SEL Kids. A member of one, or of any group under
 * it, is on the Kids team whether or not they are rostered. Resolved by
 * ancestry, so a new subgroup needs no change here.
 */
export const CAMPUS_KIDS_TEAM_ROOT_IDS: Record<number, RunsheetCampusCode> = {
  19098: 'MNL',
  19103: 'BNE',
  81535: 'SEL',
};

/**
 * The Grow Team (Group Type 23): 19108 MNL Grow Team, Manila only. A member of
 * it, or of any group under it, whatever the role, is on the Grow team and
 * views Grow runsheets there. Resolved by ancestry like the Kids team.
 */
export const CAMPUS_GROW_TEAM_ROOT_IDS: Record<number, RunsheetCampusCode> = {
  19108: 'MNL',
};

/** Rock's per-campus Ministry Team roots under "Ministry Teams" (Group Type 23). */
export const CAMPUS_MINISTRY_TEAM_ROOT_IDS: Record<number, RunsheetCampusCode> = {
  57: 'MNL',
  59: 'BNE',
  58: 'SEL',
};
