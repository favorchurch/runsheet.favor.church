import { describe, expect, it } from '@jest/globals';
import { TOOLS } from './appMcp';
import { GUIDES } from './guides';
import { checkGuides } from './kernel/app-mcp';

const names = TOOLS.map(({ name }) => name);

describe('the guides', () => {
  it('are the six of this step, each with tools that exist', () => {
    expect(checkGuides(GUIDES, names).map(({ name }) => name)).toEqual([
      'runsheet-basics',
      'runsheet-compare-services',
      'runsheet-my-roster',
      'runsheet-new-services',
      'runsheet-service-day',
      'runsheet-team-roster',
    ]);
  });

  it('name every tool in at least one of them', () => {
    const named = new Set(checkGuides(GUIDES, names).flatMap(({ tools }) => tools));
    expect(names.filter((name) => !named.has(name))).toEqual([]);
  });

  it('are refused when one names a tool that is not there', () => {
    const [first, ...others] = GUIDES;
    expect(() => checkGuides([{ ...first, text: `${first.text}\nThen call runsheet_delete.` }, ...others], names)).toThrow('runsheet_delete');
  });

  it('come with tools that only read', () => {
    expect(TOOLS.filter((tool) => tool.class !== 'read')).toEqual([]);
  });
});
