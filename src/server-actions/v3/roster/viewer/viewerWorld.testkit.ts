/**
 * People and teams for the read-only team view tests, added on top of the
 * leader roster's Rock world (leaderWorld.testkit). Only the tests import this.
 *
 * Added people (none leads anything)
 *   ZED  301  MNL Org Chart staff (GroupType 28 under the MNL root); no team of their own
 *   VERA 302  member of 5003 MNL Lights only
 *   NORA 303  no team, no staff node
 *   SAM  304  BNE Org Chart staff (GroupType 28 under the BNE root)
 *   TITLE 305 in a group named "Staff" whose parents reach no campus root, so not staff
 *   ANA  101  (leader world) member of 5001 MNL Audio and 5003 MNL Lights
 *
 * Added groups: 5007 MNL staff desk and 5008 BNE staff desk (GroupType 28), 5009
 * MNL Hospitality, 5010 BNE Greeters, 5011 BNE team with no Rock campus (under root 59).
 */
import type { FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { aliasOf } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';

export const ZED = 301;
export const VERA = 302;
export const NORA = 303;
export const SAM = 304;
export const TITLE = 305;

let nextMemberId = 9000;

export function withViewers(db: FakeDb): FakeDb {
  const member = (GroupId: number, PersonId: number, GroupRoleId: number, GroupTypeId: number) => ({
    Id: nextMemberId++,
    GroupId,
    PersonId,
    GroupRoleId,
    GroupTypeId,
    GroupMemberStatus: 1,
    IsArchived: false,
  });
  const person = (Id: number, NickName: string, LastName: string, extra: Record<string, unknown> = {}) => ({
    Id,
    NickName,
    FirstName: NickName,
    LastName,
    PrimaryCampusId: 1,
    RecordStatusValueId: 3,
    IsDeceased: false,
    PhotoId: null,
    ...extra,
  });
  db.Groups.push(
    { Id: 32893, Name: 'Manila', GroupTypeId: 28, CampusId: null, ParentGroupId: null, IsActive: true },
    { Id: 32898, Name: 'Brisbane', GroupTypeId: 28, CampusId: null, ParentGroupId: null, IsActive: true },
    { Id: 5007, Name: 'MNL Staff Desk', GroupTypeId: 28, CampusId: 1, ParentGroupId: 32893, IsActive: true },
    { Id: 5008, Name: 'BNE Staff Desk', GroupTypeId: 28, CampusId: 2, ParentGroupId: 32898, IsActive: true },
    { Id: 5009, Name: 'MNL Hospitality', GroupTypeId: 23, CampusId: 1, ParentGroupId: 57, IsActive: true },
    { Id: 5010, Name: 'BNE Greeters', GroupTypeId: 23, CampusId: 2, ParentGroupId: 59, IsActive: true },
    { Id: 5011, Name: 'BNE Uncampused', GroupTypeId: 23, CampusId: null, ParentGroupId: 59, IsActive: true },
    { Id: 59, Name: 'BNE Ministry Teams', GroupTypeId: 23, CampusId: null, ParentGroupId: null, IsActive: true },
  );
  db.GroupMembers.push(
    member(5007, ZED, 30, 28),
    member(5003, VERA, 30, 23),
    member(5008, SAM, 30, 28),
    // Named "Staff", but nothing above it reaches a campus root, so the access rule gives it no campus.
    member(5005, TITLE, 30, 28),
    // Ana is also on MNL Lights.
    member(5003, 101, 30, 23),
  );
  db.People.push(
    person(ZED, 'Zed', 'Staff'),
    person(VERA, 'Vera', 'Volunteer'),
    person(NORA, 'Nora', 'Nobody'),
    person(SAM, 'Sam', 'Brisbane', { PrimaryCampusId: 2 }),
    person(TITLE, 'Tina', 'Titled'),
  );
  for (const p of [ZED, VERA, NORA, SAM, TITLE]) db.PersonAlias.push({ Id: aliasOf(p), PersonId: p });
  return db;
}
