import { describe, expect, it } from '@jest/globals';
import {
  ALL_CAMPUSES,
  CAPTAIN_ROLE_ID,
  GROUP_TYPE_23_LEADER_ROLE_IDS,
  resolveRunsheetAccessPolicy,
} from './runsheetAccessPolicy';
import type { RunsheetPolicyGroup } from './runsheetAccessPolicy';
import type { RunsheetCampusCode } from './runsheetCampus';

describe('runsheet access policy', () => {
  it.each([
    ['Rock Administration (2)', 2],
    ['Global Staff (46)', 46],
    ['Dashboard Creator (32879)', 32879],
    ['WEB - Administration (4)', 4],
    ['WEB - General Editor (5)', 5],
  ])('%s grants global edit and all campuses', (_name, groupId) => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId, groupTypeId: 1, groupRoleId: 1 }],
      new Map(),
      new Map(),
    );

    expect(result.editorGroupIds).toEqual([String(groupId)]);
    expect(result.viewerGroupIds).toEqual([String(groupId)]);
    expect(result.runsheetCampuses).toEqual([ALL_CAMPUSES]);
  });

  // Rico (2026-12-20): "Let all Events Team members edit", own campus only.
  it.each([
    ['Member', 19],
    ['Captain', 69],
    ['role 75', 75],
  ])('lets an Events Team %s edit its own campus', (_role, groupRoleId) => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19109, groupTypeId: 23, groupRoleId }],
      new Map([[19109, { groupId: 19109, groupTypeId: 23, name: 'MNL Events Team', parentGroupId: 57 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
      new Set([20, 55, 75]),
    );

    expect(result.editorGroupIds).toEqual(['19109']);
    expect(result.viewerGroupIds).toEqual(['19109']);
    expect(result.runsheetCampuses).toEqual(['MNL']);
    expect(result.runsheetEditCampuses).toEqual(['MNL']);
  });

  it('scopes an Events Team member edit to that team campus only', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 33310, groupTypeId: 23, groupRoleId: 19 }],
      new Map([[33310, { groupId: 33310, groupTypeId: 23, name: 'BNE Events Team', parentGroupId: 59 }]]),
      new Map([
        [57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }],
        [59, { groupId: 59, groupTypeId: 23, parentGroupId: null, campus: 'BNE' }],
      ]),
      new Set([20, 55]),
    );

    expect(result.runsheetCampuses).toEqual(['BNE']);
    expect(result.runsheetEditCampuses).toEqual(['BNE']);
  });

  it.each<[string, number, RunsheetCampusCode, number, string, number]>([
    ['Unit Head', 55, 'MNL', 19109, 'MNL Events Team', 57],
    ['Unit Head', 55, 'BNE', 19120, 'BNE Events Team', 59],
    ['Unit Head', 55, 'SEL', 19130, 'SEL Events Team', 58],
    ['Overall Head', 20, 'MNL', 19109, 'MNL Events Team', 57],
    ['Overall Head', 20, 'BNE', 19120, 'BNE Events Team', 59],
    ['Overall Head', 20, 'SEL', 19130, 'SEL Events Team', 58],
  ])('lets an Events Team %s (role %i) edit its own %s campus', (_role, groupRoleId, campus, groupId, name, rootId) => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId, groupTypeId: 23, groupRoleId }],
      new Map([[groupId, { groupId, groupTypeId: 23, name, parentGroupId: rootId }]]),
      new Map([[rootId, { groupId: rootId, groupTypeId: 23, parentGroupId: null, campus }]]),
      new Set([20, 55, 69]),
    );

    expect(result.editorGroupIds).toEqual([String(groupId)]);
    expect(result.viewerGroupIds).toEqual([String(groupId)]);
    expect(result.runsheetCampuses).toEqual([campus]);
  });

  it.each([20, 55])('does not let role %i of a non-Events, non-Worship Ministry Team edit', (groupRoleId) => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19108, groupTypeId: 23, groupRoleId }],
      new Map([[19108, { groupId: 19108, groupTypeId: 23, name: 'MNL Grow Team', parentGroupId: 57 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
      new Set([20, 55]),
    );

    expect(result).toMatchObject({
      editorGroupIds: [],
      viewerGroupIds: ['19108'],
      runsheetCampuses: ['MNL'],
      runsheetEditCampuses: [],
    });
  });

  it.each([
    ['MNL', 19110, 'MNL Worship Team', 57],
    ['BNE', 19121, 'BNE Worship Team', 59],
    ['SEL', 19131, 'SEL Worship Team', 58],
  ])('lets a %s Worship Team Unit Head (role 55) edit its own campus', (campus, groupId, name, rootId) => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId, groupTypeId: 23, groupRoleId: 55 }],
      new Map([[groupId, { groupId, groupTypeId: 23, name, parentGroupId: rootId }]]),
      new Map([[rootId, { groupId: rootId, groupTypeId: 23, parentGroupId: null, campus: campus as 'MNL' | 'BNE' | 'SEL' }]]),
      new Set([20, 55]),
    );

    expect(result.editorGroupIds).toEqual([String(groupId)]);
    expect(result.viewerGroupIds).toEqual([String(groupId)]);
    expect(result.runsheetCampuses).toEqual([campus]);
    expect(result.runsheetEditCampuses).toEqual([campus]);
  });

  it.each([19, 20, 69, 75])('keeps Worship Team role %i view-only', (groupRoleId) => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19110, groupTypeId: 23, groupRoleId }],
      new Map([[19110, { groupId: 19110, groupTypeId: 23, name: 'MNL Worship Team', parentGroupId: 57 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
      new Set([20, 55, 69, 75]),
    );

    expect(result).toMatchObject({
      editorGroupIds: [],
      viewerGroupIds: ['19110'],
      runsheetCampuses: ['MNL'],
      runsheetEditCampuses: [],
    });
  });

  it.each([
    ['MNL', 57, 'MNL Deaf Ministry', 20],
    ['MNL', 57, 'MNL Hospitality Team', 19],
    ['BNE', 59, 'BNE Production Team', 69],
    ['SEL', 58, 'SEL Kids Team', 75],
    ['SEL', 58, 'SEL Ushering Team', 19],
  ] as [RunsheetCampusCode, number, string, number][])(
    'gives a %s Ministry Team member of "%s" (role %i) a view-only campus scope',
    (campus, rootId, name, groupRoleId) => {
      const result = resolveRunsheetAccessPolicy(
        [{ groupId: 19116, groupTypeId: 23, groupRoleId }],
        new Map([[19116, { groupId: 19116, groupTypeId: 23, name, parentGroupId: rootId }]]),
        new Map([[rootId, { groupId: rootId, groupTypeId: 23, parentGroupId: null, campus }]]),
        new Set([20, 55, 69, 75]),
      );

      expect(result.editorGroupIds).toEqual([]);
      expect(result.viewerGroupIds).toEqual(['19116']);
      expect(result.runsheetCampuses).toEqual([campus]);
      expect(result.runsheetEditCampuses).toEqual([]);
  
    },
  );

  it('resolves a nested Ministry Team to its campus through the team ancestry', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19120, groupTypeId: 23, groupRoleId: 19 }],
      new Map([
        [19120, { groupId: 19120, groupTypeId: 23, name: 'BNE Greeters', parentGroupId: 19119 }],
        [19119, { groupId: 19119, groupTypeId: 23, name: 'BNE Hospitality Team', parentGroupId: 59 }],
      ]),
      new Map([[59, { groupId: 59, groupTypeId: 23, parentGroupId: null, campus: 'BNE' }]]),
    );

    expect(result.runsheetCampuses).toEqual(['BNE']);
  });

  it('gives a Ministry Team outside every campus root nothing', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19121, groupTypeId: 23, groupRoleId: 19 }],
      new Map([[19121, { groupId: 19121, groupTypeId: 23, name: 'Stray Team', parentGroupId: 9999 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
    );

    expect(result).toMatchObject({ editorGroupIds: [], viewerGroupIds: [], runsheetCampuses: [] });
  });

  it('keeps a member of Ministry Teams on two campuses scoped to both campuses for view only', () => {
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 19122, groupTypeId: 23, groupRoleId: 19 },
        { groupId: 19123, groupTypeId: 23, groupRoleId: 19 },
      ],
      new Map([
        [19122, { groupId: 19122, groupTypeId: 23, name: 'MNL Hospitality Team', parentGroupId: 57 }],
        [19123, { groupId: 19123, groupTypeId: 23, name: 'BNE Hospitality Team', parentGroupId: 59 }],
      ]),
      new Map([
        [57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }],
        [59, { groupId: 59, groupTypeId: 23, parentGroupId: null, campus: 'BNE' }],
      ]),
    );

    // The channel gate narrows this to the person's home campus.
    expect(result.runsheetCampuses).toEqual(['MNL', 'BNE']);
    expect(result.runsheetEditCampuses).toEqual([]);
  });

  it.each([
    [57919, 'MNL Department Admins', 103377, 'MNL'],
    [57920, 'BNE Department Admins', 103378, 'BNE'],
    [57921, 'SEL Department Admins', 103379, 'SEL'],
    [103375, 'GLB Department Admins', 103374, ALL_CAMPUSES],
  ])('gives %s (%s) a view-only %s scope', (groupId, name, parentGroupId, campus) => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId, groupTypeId: 28, groupRoleId: 1 }],
      new Map([[groupId, { groupId, groupTypeId: 28, name, parentGroupId }]]),
      new Map([[32893, { groupId: 32893, groupTypeId: 28, parentGroupId: null, campus: 'MNL' }]]),
    );

    expect(result.editorGroupIds).toEqual([]);
    expect(result.viewerGroupIds).toEqual([String(groupId)]);
    expect(result.runsheetCampuses).toEqual([campus]);
    expect(result.runsheetEditCampuses).toEqual([]);
  });

  it('matches a Department Admin whose membership row carries a stale GroupTypeId', () => {
    // Live Rock: Sey Gacusan's MNL Department Admins membership says GroupTypeId 1.
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 57919, groupTypeId: 1, groupRoleId: 1 },
        { groupId: 24379, groupTypeId: 28, groupRoleId: 74 },
      ],
      new Map([[24379, { groupId: 24379, groupTypeId: 28, name: 'MNL Team Rosters', parentGroupId: 103377 }]]),
      new Map([[32893, { groupId: 32893, groupTypeId: 28, parentGroupId: null, campus: 'MNL' }]]),
    );

    expect(result.editorGroupIds).toEqual([]);
    expect(result.viewerGroupIds).toEqual(['57919']);
    expect(result.runsheetCampuses).toEqual(['MNL']);
    expect(result.runsheetEditCampuses).toEqual([]);
  });

  it('grants nothing to other Access-tree groups such as Favor Calls Admins', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 133453, groupTypeId: 28, groupRoleId: 1 }],
      new Map([[133453, { groupId: 133453, groupTypeId: 28, name: 'MNL Favor Calls Admins', parentGroupId: 103377 }]]),
      new Map([[32893, { groupId: 32893, groupTypeId: 28, parentGroupId: null, campus: 'MNL' }]]),
    );

    expect(result).toMatchObject({ editorGroupIds: [], viewerGroupIds: [], runsheetCampuses: [], runsheetEditCampuses: [] });
  });

  it('keeps view-only campuses out of the edit campuses', () => {
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 7001, groupTypeId: 28, groupRoleId: 1 },
        { groupId: 103375, groupTypeId: 28, groupRoleId: 1 },
        { groupId: 19116, groupTypeId: 23, groupRoleId: 19 },
      ],
      new Map([
        [7001, { groupId: 7001, groupTypeId: 28, name: 'BNE Staff', parentGroupId: 32898 }],
        [103375, { groupId: 103375, groupTypeId: 28, name: 'GLB Department Admins', parentGroupId: 103374 }],
        [19116, { groupId: 19116, groupTypeId: 23, name: 'MNL Hospitality Team', parentGroupId: 57 }],
      ]),
      new Map([
        [32898, { groupId: 32898, groupTypeId: 28, parentGroupId: null, campus: 'BNE' }],
        [57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }],
      ]),
    );

    expect(result.editorGroupIds).toEqual(['7001']);
    expect(result.runsheetCampuses).toEqual(['BNE', ALL_CAMPUSES, 'MNL']);
    expect(result.runsheetEditCampuses).toEqual(['BNE']);
  });

  it('lets a YTH Events Team Captain edit its MNL campus', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 32929, groupTypeId: 23, groupRoleId: 69 }],
      new Map([
        [32929, { groupId: 32929, groupTypeId: 23, name: 'YTH Events Team', parentGroupId: 19114 }],
      ]),
      new Map([
        [57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }],
        [19114, { groupId: 19114, groupTypeId: 23, parentGroupId: 57, campus: null }],
      ]),
      new Set([69]),
    );

    expect(result.editorGroupIds).toEqual(['32929']);
    expect(result.viewerGroupIds).toEqual(['32929']);
    expect(result.runsheetCampuses).toEqual(['MNL']);
    expect(result.runsheetEditCampuses).toEqual(['MNL']);
  });

  it('reports the campus of Org Chart staff nodes as staff campuses', () => {
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 32894, groupTypeId: 28, groupRoleId: 1 },
        { groupId: 32884, groupTypeId: 28, groupRoleId: 1 },
        { groupId: 19109, groupTypeId: 23, groupRoleId: 19 },
      ],
      new Map([
        [32894, { groupId: 32894, groupTypeId: 28, name: 'MNL Staff', parentGroupId: 32893 }],
        [32884, { groupId: 32884, groupTypeId: 28, name: 'MNL Dashboard Viewers', parentGroupId: 103377 }],
        [19109, { groupId: 19109, groupTypeId: 23, name: 'MNL Events Team', parentGroupId: 57 }],
      ]),
      new Map([
        [32893, { groupId: 32893, groupTypeId: 28, parentGroupId: null, campus: 'MNL' }],
        [57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }],
      ]),
    );

    expect(result.staffCampuses).toEqual(['MNL']);
  });

  it('reports no staff campus for Ministry Team or Access-tree memberships alone', () => {
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 32884, groupTypeId: 28, groupRoleId: 1 },
        { groupId: 19109, groupTypeId: 23, groupRoleId: 19 },
      ],
      new Map([
        [32884, { groupId: 32884, groupTypeId: 28, name: 'MNL Dashboard Viewers', parentGroupId: 103377 }],
        [19109, { groupId: 19109, groupTypeId: 23, name: 'MNL Events Team', parentGroupId: 57 }],
      ]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
    );

    expect(result.staffCampuses).toEqual([]);
  });

  it('keeps a non-Events Ministry Team leader view-only', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19110, groupTypeId: 23, groupRoleId: 69 }],
      new Map([[19110, { groupId: 19110, groupTypeId: 23, name: 'MNL Worship Team', parentGroupId: 57 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
      new Set([69]),
    );

    expect(result.editorGroupIds).toEqual([]);
    expect(result.viewerGroupIds).toEqual(['19110']);
    expect(result.runsheetCampuses).toEqual(['MNL']);
    expect(result.runsheetEditCampuses).toEqual([]);
  });

  it('gives the Grow Team a view-only campus scope like any Ministry Team', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19108, groupTypeId: 23, groupRoleId: 20 }],
      new Map([[19108, { groupId: 19108, groupTypeId: 23, name: 'MNL Grow Team', parentGroupId: 57 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
      new Set([20]),
    );

    expect(result).toMatchObject({
      editorGroupIds: [],
      viewerGroupIds: ['19108'],
      runsheetCampuses: ['MNL'],
      runsheetEditCampuses: [],
    });
  });

  it('grants an unlisted GroupType 1 group by its Web Developer name', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 9000, groupTypeId: 1, groupRoleId: 1 }],
      new Map([[9000, { groupId: 9000, groupTypeId: 1, name: 'GLB | Web Developer' }]]),
      new Map(),
    );

    expect(result.editorGroupIds).toEqual(['9000']);
    expect(result.viewerGroupIds).toEqual(['9000']);
    expect(result.runsheetCampuses).toEqual([ALL_CAMPUSES]);
  });

  it('does not grant the Web Developer name to a GroupType 23 team', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 9001, groupTypeId: 23, groupRoleId: 19 }],
      new Map([[9001, { groupId: 9001, groupTypeId: 23, name: 'GLB | Web Developer', parentGroupId: 57 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
      new Set([69]),
    );

    // Only the campus view a plain Ministry Team gets; no global or edit grant.
    expect(result.editorGroupIds).toEqual([]);
    expect(result.viewerGroupIds).toEqual(['9001']);
    expect(result.runsheetCampuses).toEqual(['MNL']);
  });

  it('uses the supplied campus-root map when resolving a campus', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 7002, groupTypeId: 28, groupRoleId: 1 }],
      new Map([[7002, { groupId: 7002, groupTypeId: 28, name: 'MNL Staff', parentGroupId: 32893 }]]),
      new Map(),
      new Set(),
    );

    // The policy API models the resolver's independent root source here.
    const withAuthoritativeRoot = resolveRunsheetAccessPolicy(
      [{ groupId: 7002, groupTypeId: 28, groupRoleId: 1 }],
      new Map([[7002, { groupId: 7002, groupTypeId: 28, name: 'MNL Staff', parentGroupId: 32893 }]]),
      new Map([[32893, { groupId: 32893, groupTypeId: 28, parentGroupId: null, campus: 'MNL' }]]),
      new Set(),
    );

    expect(result.runsheetCampuses).toEqual([]);
    expect(withAuthoritativeRoot.runsheetCampuses).toEqual(['MNL']);
  });

  it('does not cross GroupType ancestry when resolving a campus', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 7003, groupTypeId: 28, groupRoleId: 1 }],
      new Map([
        [7003, { groupId: 7003, groupTypeId: 28, name: 'Unrooted Staff', parentGroupId: 19109 }],
        [19109, { groupId: 19109, groupTypeId: 23, name: 'MNL Events Team', parentGroupId: 57 }],
      ]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
    );

    // An Org Unit group with no resolvable campus grants nothing.
    expect(result.editorGroupIds).toEqual([]);
    expect(result.runsheetCampuses).toEqual([]);
  });

  it('uses the approved leader-role fallback only when the Rock role lookup failed', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 19116, groupTypeId: 23, groupRoleId: GROUP_TYPE_23_LEADER_ROLE_IDS[2] }],
      new Map([[19116, { groupId: 19116, groupTypeId: 23, name: 'MNL Hospitality Team', parentGroupId: 57 }]]),
      new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' }]]),
      new Set(),
      true,
    );

    expect(result.editorGroupIds).toEqual([]);
    expect(result.usedLeaderRoleFallback).toBe(true);
  });

  it.each([
    {
      name: 'Org Chart staff edits only its campus',
      membership: { groupId: 7001, groupTypeId: 28, groupRoleId: 1 },
      group: { groupId: 7001, groupTypeId: 28, name: 'BNE Staff', parentGroupId: 32898 },
      root: { groupId: 32898, groupTypeId: 28, name: 'Brisbane', parentGroupId: null, campus: 'BNE' as const },
      expectedEditor: ['7001'],
      expectedViewer: ['7001'],
      expectedCampuses: ['BNE'],
    },
    {
      name: 'Events Team Potential Captain edits its campus',
      membership: { groupId: 19109, groupTypeId: 23, groupRoleId: 70 },
      group: { groupId: 19109, groupTypeId: 23, name: 'MNL Events Team', parentGroupId: 57 },
      root: { groupId: 57, groupTypeId: 23, name: 'Manila', parentGroupId: null, campus: 'MNL' as const },
      expectedEditor: ['19109'],
      expectedViewer: ['19109'],
      expectedCampuses: ['MNL'],
    },
    {
      name: 'unrelated membership is denied',
      membership: { groupId: 9001, groupTypeId: 99, groupRoleId: 1 },
      group: { groupId: 9001, groupTypeId: 99, name: 'Unrelated Group', parentGroupId: null },
      root: undefined,
      expectedEditor: [],
      expectedViewer: [],
      expectedCampuses: [],
    },
  ])('$name', ({ membership, group, root, expectedEditor, expectedViewer, expectedCampuses }) => {
    const groups = new Map([[group.groupId, group]]);
    const roots = root ? new Map([[root.groupId, root]]) : new Map();
    const result = resolveRunsheetAccessPolicy([membership], groups, roots, new Set([69]));

    expect(result.editorGroupIds).toEqual(expectedEditor);
    expect(result.viewerGroupIds).toEqual(expectedViewer);
    expect(result.runsheetCampuses).toEqual(expectedCampuses);
  });

  describe('team-name matching', () => {
    const root = new Map([[57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' as const }]]);
    const resolveFor = (name: string, groupRoleId: number) =>
      resolveRunsheetAccessPolicy(
        [{ groupId: 19109, groupTypeId: 23, groupRoleId }],
        new Map([[19109, { groupId: 19109, groupTypeId: 23, name, parentGroupId: 57 }]]),
        root,
      );

    it('recognises an Events Team name with surrounding whitespace or other casing', () => {
      expect(resolveFor('  MNL Events Team  ', 55).runsheetEditCampuses).toEqual(['MNL']);
      expect(resolveFor('mnl EVENTS TEAM', 20).runsheetEditCampuses).toEqual(['MNL']);
    });

    it('requires "Events Team" to end the name before granting edit', () => {
      const result = resolveFor('MNL Events Team Volunteers', 55);
      expect(result.runsheetCampuses).toEqual(['MNL']);
      expect(result.runsheetEditCampuses).toEqual([]);
      expect(result.editorGroupIds).toEqual([]);
    });

    it('requires "Worship Team" to end the name before granting edit', () => {
      const result = resolveFor('MNL Worship Team Interns', 55);
      expect(result.runsheetCampuses).toEqual(['MNL']);
      expect(result.runsheetEditCampuses).toEqual([]);
      expect(result.editorGroupIds).toEqual([]);
    });

    it('recognises a Worship Team name with surrounding whitespace or other casing', () => {
      expect(resolveFor('  MNL Worship Team  ', 55).runsheetEditCampuses).toEqual(['MNL']);
      expect(resolveFor('mnl WORSHIP TEAM', 55).runsheetEditCampuses).toEqual(['MNL']);
    });
  });

  it('ignores Deaf Ministry and Events Team names outside GroupType 23', () => {
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 501, groupTypeId: 99, groupRoleId: 55 },
        { groupId: 502, groupTypeId: 99, groupRoleId: 55 },
      ],
      new Map([
        [501, { groupId: 501, groupTypeId: 99, name: 'MNL Deaf Ministry', parentGroupId: 57 }],
        [502, { groupId: 502, groupTypeId: 99, name: 'MNL Events Team', parentGroupId: 57 }],
      ]),
      new Map([[57, { groupId: 57, groupTypeId: 99, parentGroupId: null, campus: 'MNL' as const }]]),
    );
    expect(result.runsheetCampuses).toEqual([]);
  });

  it('reports no leader-role fallback unless the lookup failed', () => {
    expect(resolveRunsheetAccessPolicy([], new Map(), new Map()).usedLeaderRoleFallback).toBe(false);
  });

  it('grants the Web Developer name regardless of case and padding', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 8123, groupTypeId: 1 }],
      new Map([[8123, { groupId: 8123, groupTypeId: 1, name: '  GLB | WEB Developer ' }]]),
      new Map(),
    );
    expect(result.runsheetEditCampuses).toEqual([ALL_CAMPUSES]);
  });

  it('terminates on a cyclic ancestry and grants nothing', () => {
    const result = resolveRunsheetAccessPolicy(
      [{ groupId: 1, groupTypeId: 28, groupRoleId: 1 }],
      new Map([
        [1, { groupId: 1, groupTypeId: 28, name: 'A', parentGroupId: 2 }],
        [2, { groupId: 2, groupTypeId: 28, name: 'B', parentGroupId: 1 }],
      ]),
      new Map(),
    );
    expect(result.runsheetCampuses).toEqual([]);
    expect(result.editorGroupIds).toEqual([]);
  });

  it('lists each campus and group once across overlapping memberships', () => {
    const groups = new Map([
      [7001, { groupId: 7001, groupTypeId: 28, name: 'MNL Staff', parentGroupId: 32893 }],
      [7002, { groupId: 7002, groupTypeId: 28, name: 'MNL Creative', parentGroupId: 32893 }],
    ]);
    const roots = new Map([[32893, { groupId: 32893, groupTypeId: 28, parentGroupId: null, campus: 'MNL' as const }]]);
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 7001, groupTypeId: 28, groupRoleId: 1 },
        { groupId: 7001, groupTypeId: 28, groupRoleId: 2 },
        { groupId: 7002, groupTypeId: 28, groupRoleId: 1 },
      ],
      groups,
      roots,
    );
    expect(result.editorGroupIds).toEqual(['7001', '7002']);
    expect(result.viewerGroupIds).toEqual(['7001', '7002']);
    expect(result.runsheetCampuses).toEqual(['MNL']);
    expect(result.runsheetEditCampuses).toEqual(['MNL']);
  });
});

describe('team claims for Kids and Grow runsheets', () => {
  const MNL_ROOT = [57, { groupId: 57, groupTypeId: 23, parentGroupId: null, campus: 'MNL' as const }] as const;
  const BNE_ROOT = [59, { groupId: 59, groupTypeId: 23, parentGroupId: null, campus: 'BNE' as const }] as const;
  const ORG_ROOT = [32893, { groupId: 32893, groupTypeId: 28, parentGroupId: null, campus: 'MNL' as const }] as const;
  const team = (groupId: number, name: string, parentGroupId: number) =>
    [groupId, { groupId, groupTypeId: 23, name, parentGroupId }] as const;
  const groups = new Map<number, RunsheetPolicyGroup>([
    team(19098, 'MNL Favor Kids Team', 57),
    team(19190, 'MNL Kids Check-in', 19098),
    team(19191, 'MNL Kids Check-in Greeters', 19190),
    team(19103, 'BNE KIDS TEAM', 59),
    team(19108, 'MNL Grow Team', 57),
    team(19150, 'MNL Grow Care', 19108),
    team(19151, 'MNL Grow Care Greeters', 19150),
    team(19109, 'MNL Events Team', 57),
    team(19120, 'BNE Events Team', 59),
    team(20001, 'MNL Production Team', 57),
    team(20002, 'MNL Hospitality', 57),
    [32894, { groupId: 32894, groupTypeId: 28, name: 'MNL Pastors', parentGroupId: 32893 }] as const,
    [99999, { groupId: 99999, groupTypeId: 28, name: 'Access tree', parentGroupId: null }] as const,
  ]);
  const roots = new Map<number, RunsheetPolicyGroup>([MNL_ROOT, BNE_ROOT, ORG_ROOT]);
  const LEADERS = new Set([20, 55, 69, 75]);
  const resolve = (groupId: number, groupTypeId: number, groupRoleId: number, leaders: Set<number> = LEADERS) =>
    resolveRunsheetAccessPolicy([{ groupId, groupTypeId, groupRoleId }], groups, roots, leaders);

  it('gives a plain Ministry Team member of another team the campus but no team claim', () => {
    const result = resolve(20001, 23, 19);
    expect(result.runsheetCampuses).toEqual(['MNL']);
    expect(result.teamRunsheetCampuses).toEqual([]);
    expect(result.kidsTeamCampuses).toEqual([]);
  });

  it('K1: Org Chart staff and pastors at their own campus', () => {
    expect(resolve(32894, 28, 1)).toMatchObject({ teamRunsheetCampuses: ['MNL'], kidsTeamCampuses: [] });
    // A GroupType 28 group outside the campus roots grants nothing.
    expect(resolve(99999, 28, 1)).toMatchObject({ runsheetCampuses: [], teamRunsheetCampuses: [] });
  });

  it.each([
    [57919, 'MNL'],
    [57920, 'BNE'],
    [57921, 'SEL'],
    [103375, ALL_CAMPUSES],
  ])('K2: Department Admin %i is on the team for %s', (groupId, scope) => {
    // Rock can keep a stale GroupTypeId on the membership row.
    expect(resolve(groupId, 1, 1).teamRunsheetCampuses).toEqual([scope]);
    expect(resolve(groupId, 28, 1).teamRunsheetCampuses).toEqual([scope]);
  });

  it('K3: a leader role in any Ministry Team, by Rock IsLeader, not by name', () => {
    expect(resolve(20001, 23, 55).teamRunsheetCampuses).toEqual(['MNL']);
    expect(resolve(20002, 23, 75).teamRunsheetCampuses).toEqual(['MNL']);
    expect(resolve(20001, 23, 19).teamRunsheetCampuses).toEqual([]);
    // Rock's lookup is authoritative: a role it marks as leader counts, one it does not does not.
    expect(resolve(20001, 23, 88, new Set([88])).teamRunsheetCampuses).toEqual(['MNL']);
    expect(resolve(20001, 23, 69, new Set([88])).teamRunsheetCampuses).toEqual([]);
  });

  it('K3: falls back to roles 20, 55 and 75 when the leader lookup returned nothing', () => {
    expect([...GROUP_TYPE_23_LEADER_ROLE_IDS]).toEqual([20, 55, 75]);
    for (const role of GROUP_TYPE_23_LEADER_ROLE_IDS) {
      expect(resolveRunsheetAccessPolicy([{ groupId: 20001, groupTypeId: 23, groupRoleId: role }], groups, roots, new Set(), true).teamRunsheetCampuses).toEqual(['MNL']);
    }
    expect(resolveRunsheetAccessPolicy([{ groupId: 20001, groupTypeId: 23, groupRoleId: 19 }], groups, roots).teamRunsheetCampuses).toEqual([]);
  });

  it('K3: a Captain (role 69) of another team is not a team leader, with a working lookup or a failed one', () => {
    // Rock's lookup marks 69 as a leader role here (LEADERS), and it still does not count.
    expect(LEADERS.has(CAPTAIN_ROLE_ID)).toBe(true);
    const working = resolve(20001, 23, CAPTAIN_ROLE_ID);
    expect(working.teamRunsheetCampuses).toEqual([]);
    expect(working.runsheetCampuses).toEqual(['MNL']);
    for (const lookup of [new Set<number>(), new Set([CAPTAIN_ROLE_ID])]) {
      const failed = resolveRunsheetAccessPolicy([{ groupId: 20001, groupTypeId: 23, groupRoleId: CAPTAIN_ROLE_ID }], groups, roots, lookup, true);
      expect(failed.teamRunsheetCampuses).toEqual([]);
      expect(failed.usedLeaderRoleFallback).toBe(true);
    }
  });

  it('a Captain keeps what the Events, Kids and Grow teams give', () => {
    expect(resolve(19109, 23, CAPTAIN_ROLE_ID).teamRunsheetCampuses).toEqual(['MNL']);
    expect(resolve(19190, 23, CAPTAIN_ROLE_ID).kidsTeamCampuses).toEqual(['MNL']);
    expect(resolve(19150, 23, CAPTAIN_ROLE_ID).growTeamCampuses).toEqual(['MNL']);
  });

  it('K4: any member of an Events Team, whatever the role', () => {
    expect(resolve(19109, 23, 19).teamRunsheetCampuses).toEqual(['MNL']);
    expect(resolve(19120, 23, 19).teamRunsheetCampuses).toEqual(['BNE']);
    // Every Events Team member also edits its own campus (Rico, 2026-12-20).
    expect(resolve(19109, 23, 19).runsheetEditCampuses).toEqual(['MNL']);
  });

  it('G: a global edit group is on the team for every campus', () => {
    expect(resolve(32879, 1, 1)).toMatchObject({ teamRunsheetCampuses: [ALL_CAMPUSES], runsheetEditCampuses: [ALL_CAMPUSES] });
  });

  it.each([
    ['the Kids team itself', 19098, 'MNL'],
    ['a subgroup', 19190, 'MNL'],
    ['a sub-subgroup', 19191, 'MNL'],
    ['BNE Kids team', 19103, 'BNE'],
  ])('KT: %s (group %i) is the %s Kids team', (_what, groupId, campus) => {
    const result = resolve(groupId, 23, 19);
    expect(result.kidsTeamCampuses).toEqual([campus]);
    expect(result.runsheetCampuses).toEqual([campus]);
    // The Kids team is not a general team claim, and never edits.
    expect(result.teamRunsheetCampuses).toEqual([]);
    expect(result.runsheetEditCampuses).toEqual([]);
  });

  it.each([
    ['the Grow Team itself', 19108],
    ['a subgroup', 19150],
    ['a sub-subgroup', 19151],
  ])('GT: %s (group %i) is on the MNL Grow team whatever the role, view only', (_what, groupId) => {
    for (const role of [19, 20, 69]) {
      const result = resolve(groupId, 23, role);
      expect(result.growTeamCampuses).toEqual(['MNL']);
      expect(result.runsheetCampuses).toEqual(['MNL']);
      // The Grow team claim is not Kids and not a general team claim, and adds no edit rights.
      expect(result.kidsTeamCampuses).toEqual([]);
      expect(result.runsheetEditCampuses).toEqual([]);
    }
    expect(resolve(groupId, 23, 19).teamRunsheetCampuses).toEqual([]);
  });

  it('GT: the Kids team and other teams carry no Grow claim, and the Grow team no Kids claim', () => {
    expect(resolve(19190, 23, 19).growTeamCampuses).toEqual([]);
    expect(resolve(20001, 23, 19).growTeamCampuses).toEqual([]);
    expect(resolve(19109, 23, 19).growTeamCampuses).toEqual([]);
    expect(resolve(19150, 23, 19).kidsTeamCampuses).toEqual([]);
  });

  it('KT: does not count a sibling team, nor a cyclic parent chain', () => {
    expect(resolve(20001, 23, 19).kidsTeamCampuses).toEqual([]);
    const cyclicGrow = new Map<number, RunsheetPolicyGroup>([team(30003, 'A', 30004), team(30004, 'B', 30003)]);
    expect(resolveRunsheetAccessPolicy([{ groupId: 30003, groupTypeId: 23, groupRoleId: 19 }], cyclicGrow, roots, LEADERS).growTeamCampuses).toEqual([]);
    const cyclic = new Map<number, RunsheetPolicyGroup>([team(30001, 'A', 30002), team(30002, 'B', 30001)]);
    expect(resolveRunsheetAccessPolicy([{ groupId: 30001, groupTypeId: 23, groupRoleId: 19 }], cyclic, roots, LEADERS).kidsTeamCampuses).toEqual([]);
  });

  it('unions claims across memberships', () => {
    const result = resolveRunsheetAccessPolicy(
      [
        { groupId: 19190, groupTypeId: 23, groupRoleId: 19 },
        { groupId: 19120, groupTypeId: 23, groupRoleId: 19 },
      ],
      groups,
      roots,
      LEADERS,
    );
    expect(result.kidsTeamCampuses).toEqual(['MNL']);
    expect(result.teamRunsheetCampuses).toEqual(['BNE']);
    expect(result.runsheetCampuses).toEqual(['MNL', 'BNE']);
  });
});
